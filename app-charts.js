/* Charts are optional on first paint. Load the same pinned assets only when
   a visible chart needs them. Concurrent callers share one attempt. */
(() => {
  'use strict';
  const sources = [
    ['https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js','sha384-dug+JxfBvklEQdJ4AYuBBAIScUz0bVN73xpy273gcAwHjb3qI0fXmuYNaNfdyYJG'],
    ['https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js','sha384-9nhczxUqK87bcKHh20fSQcTGD4qq5GhayNYSYWqwBkINBhOfQLg/P5HG5lF1urn4']
  ];
  const subscribers = new Set();
  let pending = null, retryAfter = 0;
  function load([src, integrity]) {
    return new Promise(resolve => {
      const script = document.createElement('script');
      const done = () => {
        clearTimeout(timer);
        script.remove();
        resolve(typeof window.Chart === 'function');
      };
      const timer = setTimeout(done, 6500);
      script.src = src;
      script.integrity = integrity;
      script.crossOrigin = 'anonymous';
      script.async = true;
      script.onload = script.onerror = done;
      document.head.append(script);
    });
  }
  function whenReady(callback) {
    if (window.Chart || Date.now() < retryAfter) return false;
    subscribers.add(callback);
    if (!pending) pending = (async () => {
      for (const source of sources) if (await load(source)) break;
      if (!window.Chart) retryAfter = Date.now() + 15000;
      pending = null;
      const listeners = [...subscribers];
      subscribers.clear();
      for (const listener of listeners) listener();
    })();
    return true;
  }
  window.DevFitCharts = Object.freeze({whenReady});
})();
