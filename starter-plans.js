/* Optional first-run examples. Never records a workout or meal as completed. */
(function(root){
  'use strict';
  const lowerA=['Goblet squat','Dumbbell Romanian deadlift','Standing calf raise'];
  const lowerB=['Leg press','Seated leg curl','Standing calf raise'];
  const upperA=['Dumbbell bench press','Seated cable row','Lat pulldown','Dumbbell lateral raise'];
  const upperB=['Incline dumbbell press','Lat pulldown','Chest-supported row','Dumbbell shoulder press'];
  const fullA=[lowerA[0],upperA[0],upperA[1],lowerA[1]];
  const fullB=[lowerB[0],upperB[0],upperB[1],lowerB[1]];
  const fullC=[lowerA[0],upperB[3],upperB[2],lowerB[1]];
  const routines={
    2:[['Full body A',fullA],['Full body B',fullB]],
    3:[['Full body A',fullA],['Full body B',fullB],['Full body C',fullC]],
    4:[['Upper A',upperA],['Lower A',lowerA],['Upper B',upperB],['Lower B',lowerB]]
  };
  function workoutPlan(days,id){
    if(!Object.hasOwn(routines,days)||typeof id!=='function')return null;
    return {name:'Starter · '+days+' days per week',notes:'Gym example. Spread sessions across the week and start with loads you can control. Rest between sessions as needed. Change any exercise to suit your equipment.',
      workouts:routines[days].map(([name,exercises])=>({id:id(),name,exercises:exercises.map(name=>({id:id(),name,tSets:2,tReps:8,tRepsMax:12}))}))};
  }
  function addWorkoutPlan(existing,days,id){
    const d=existing??{plan:{workouts:[]},sessions:[]};
    if(typeof d!=='object'||Array.isArray(d))return null;
    const plan=d.plan;
    if(plan&&(typeof plan!=='object'||Array.isArray(plan)||plan.name||plan.client||plan.notes||
      (plan.workouts!=null&&(!Array.isArray(plan.workouts)||plan.workouts.length))))return null;
    if(d.sessions!=null&&(!Array.isArray(d.sessions)||d.sessions.length))return null;
    const next=workoutPlan(days,id);
    return next?{...d,sessions:[],plan:{...plan,...next}}:null;
  }
  const menu=[
    ['Breakfast','Oats, plain yogurt and banana',25],
    ['Lunch','Chicken or tofu rice bowl with vegetables',30],
    ['Dinner','Fish or tempeh, rice and mixed vegetables',35],
    ['Snack','Fruit with plain yogurt or soy yogurt',10]
  ];
  function mealOutline(calories){
    const n=Math.round(Number(calories));
    if(!Number.isFinite(n)||n<=0||n>10000)return [];
    let left=n;
    return menu.map(([meal,example,share],i)=>{
      const kcal=i===menu.length-1?left:Math.floor(n*share/100);
      left-=kcal;
      return {meal,example,kcal};
    });
  }
  root.DevFitStarter=Object.freeze({workoutPlan,addWorkoutPlan,mealOutline});
})(globalThis);
