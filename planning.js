(() => {
  const STORAGE = 'emi-cal-plans-v1';
  const fields = ['principal','rate','rateUnit','emi','currency','month','year','fy','actions'];
  const types = {down:'Down payment', disbursement:'Additional disbursement', emi:'EMI change', rate:'Interest rate change'};
  const copy = value => JSON.parse(JSON.stringify(value));
  const current = () => Object.fromEntries(fields.map(k => [k, copy(state[k])]));
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let store = { plans: [], activeId: null };
  let storedPlanCollection = false;
  let storageWarning = '';
  let draft = null;
  let draftSource = null;
  const sessionDrafts = new Map();
  const sessionEventOrigins = new Map();
  let selected = new Set();
  let comparisonSelectionInitialized = false;
  let selectedMetrics = new Set(['interest','total','duration','payoff']);
  const graphMetrics = new Set(['balance']);
  const COMPARISON_SETTINGS = 'emi-cal-comparison';
  let animateGraph = null;
  let comparisonOrder = [];
  let draggedComparisonPlan = null;
  let activeView = 'calculator';
  let journeySource = 'calculator';
  const journeyPage = document.createElement('section');
  journeyPage.id = 'journeyPage'; journeyPage.className = 'workspace-page journey-page'; journeyPage.hidden = true;
  document.getElementById('comparePage').after(journeyPage);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
    if (saved && Array.isArray(saved.plans)) {
      storedPlanCollection = true;
      store.plans = saved.plans.filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && p.data && typeof p.data.actions === 'object');
      store.activeId = saved.activeId;
    }
  } catch (_) { storageWarning = 'Saved plans could not be read. Your current calculator is still available.'; }
  function syncPlanSelectors() {
    const count=document.getElementById('activePlanCount'), active=store.plans.find(p=>p.id===store.activeId);
    const journeyButton=document.getElementById('calculatorJourney');if(journeyButton)journeyButton.hidden=!active;
    if(count){const total=active?eventsOf(active.data).length:0;count.textContent=`${total} ${total===1?'event':'events'}`;}
    const name=document.getElementById('activePlanName');if(name)name.textContent=active?.name||'No Loan Plan';
    const deleteButton=document.getElementById('activePlanDelete'),editButton=document.getElementById('activePlanEdit'),duplicate=document.getElementById('newPlanDuplicate');
    if(deleteButton)deleteButton.hidden=!active;if(editButton)editButton.hidden=!active;if(duplicate)duplicate.hidden=!active;
    const empty=document.getElementById('noLoanPlan');if(empty)empty.hidden=!!active;
    const card=document.querySelector('#calculatorPage .active-plan-card');if(card)card.hidden=!active;
    document.getElementById('calculatorPage')?.classList.toggle('empty-loan',!active);
    const controls=document.querySelector('#calculatorPage .controls'),charts=document.querySelector('#calculatorPage .right');if(controls)controls.hidden=!active;if(charts)charts.hidden=!active;
    const signature=JSON.stringify([amountGrouping,store.plans.map(p=>[p.id,p.name,p.data.month,p.data.year,p.data.currency,eventsOf(p.data)])]);
    for (const id of ['calculatorPlanSelect','planningPlanSelect']) {
      const select=document.getElementById(id);if(!select)continue;
      if(select.dataset.signature!==signature){
        select.replaceChildren(...store.plans.map(p=>{
          const events=eventsOf(p.data);
          const label=`${p.name} \u2014 ${events.length} ${events.length===1?'event':'events'}`;
          const option=new Option(label,p.id);
          option.title=option.text;
          return option;
        }));
        select.dataset.signature=signature;
      }
      select.disabled=!store.plans.length;
      if(id==='calculatorPlanSelect')select.closest('.plan-picker').hidden=!store.plans.length;
      select.value=store.activeId;
      select.title=select.selectedOptions[0]?.text || '';
    }
  }
  function save() {
    syncPlanSelectors();
    try { localStorage.setItem(STORAGE, JSON.stringify(store)); storageWarning = ''; return true; }
    catch (_) { storageWarning = 'Plans could not be saved in this browser. Check available storage or browser privacy settings.'; return false; }
  }
  function warning() { return storageWarning ? `<p class="planning-warning" role="alert">${esc(storageWarning)}</p>` : ''; }
  function activePlan() { return store.plans.find(p => p.id === store.activeId); }
  function persistActivePlan() {
    const plan = activePlan();
    if (!plan) return;
    const next=current();
    if(activeView==='calculator' && JSON.stringify(plan.data)!==JSON.stringify(next)) { sessionDrafts.delete(plan.id); if(draftSource===plan.id){draft=null;draftSource=null;} }
    plan.data = next;
    save();
    const label = document.getElementById('activePlanName');
    if (label) label.textContent = plan.name;
    const status = document.getElementById('storageStatus');
    if (status) { status.textContent = storageWarning || 'Saved on this device'; status.classList.toggle('planning-warning', !!storageWarning); }
  }
  window.persistActivePlan = persistActivePlan;
  function loadPlan(id) {
    const plan = store.plans.find(p => p.id === id);
    if (!plan || id===store.activeId) return;
    persistActivePlan();
    if(draft && draftSource)sessionDrafts.set(draftSource,copy(draft));
    store.activeId = id;
    Object.assign(state, copy(plan.data));
    state.actions ||= {};
    draft = sessionDrafts.has(id)?copy(sessionDrafts.get(id)):null; draftSource = draft?id:null;
    if(activeView==='planning' && !draft)resetDraft();
    save();
    update(false);
  }
  if (!activePlan() && store.plans.length) store.activeId=store.plans[0].id;
  if (!activePlan() && !storedPlanCollection) {
    const plan = {id: uid(), name:'My loan', data:current()};
    store.plans.push(plan); store.activeId = plan.id; save();
  } else if (activePlan()) {
    Object.assign(state, copy(activePlan().data));
    state.actions ||= {};
    update(false);
  } else {
    Object.assign(state,{principal:0,rate:0,emi:0,actions:{},open:false,pinned:false,summaryCollapsed:true});
    update(false);
  }
  const icon = '<svg class="nav-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 19V5m0 14h16M7 15l4-5 3 3 5-7"/></svg>';
  function showPage(view) {
    activeView = view;
    document.body.classList.toggle('compare-view', view === 'compare');
    document.body.classList.toggle('planning-view', view === 'planning');
    document.body.classList.toggle('journey-view', view === 'journey');
    updateSummarySpacing();
    document.getElementById('calculatorPage').hidden = view !== 'calculator';
    document.getElementById('planningPage').hidden = view !== 'planning';
    document.getElementById('comparePage').hidden = view !== 'compare';
    journeyPage.hidden = view !== 'journey';
    if (view === 'journey') renderJourney();
    for (const [id, name] of [['calculatorNav','calculator'],['planningNav','planning'],['compareNav','compare']]) {
      const el = document.getElementById(id);
      el.classList.toggle('active', view === name);
      if (view === name) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
    }
    if (view === 'planning') { if(activePlan() && (!draft || draftSource !== store.activeId)) resetDraft(); renderPlanning(); }
    if (view === 'compare') {
      if(!comparisonSelectionInitialized){selected=new Set(store.plans.filter(plan=>summary(plan.data).complete).slice(0,5).map(plan=>plan.id));comparisonSelectionInitialized=true;}
      renderCompare();
    }
    window.scrollTo({top:0, behavior:'auto'});
  }
  document.getElementById('calculatorNav').onclick = () => showPage('calculator');
  document.getElementById('planningNav').onclick = () => showPage('planning');
  document.getElementById('openPlanner').onclick = () => showPage('planning');
  document.getElementById('openPlanner').insertAdjacentHTML('afterend', '<button type="button" class="button journey-launch" id="calculatorJourney"><span aria-hidden="true">&#10022;</span> Loan journey</button>');
  document.getElementById('calculatorJourney').onclick = () => openJourney('calculator');
  document.getElementById('compareNav').onclick = () => showPage('compare');
  const controls=document.querySelector('.controls'), column=document.createElement('div');
  column.className='calculator-column';
  controls.before(column);
  column.innerHTML=`<section class="card active-plan-card" aria-labelledby="activePlanTitle"><div class="active-plan-card-heading"><div><div class="eyebrow">Your loan</div><h3 id="activePlanTitle">Active plan</h3></div><span class="active-plan-count" id="activePlanCount"></span></div><div class="active-plan-row"><strong id="activePlanName"></strong><button type="button" class="active-plan-edit" id="activePlanEdit" aria-label="Rename active plan" title="Rename plan"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20l4-.8L19 8.2 15.8 5 4.8 16zM14.5 6.3l3.2 3.2"/></svg></button><button type="button" class="active-plan-edit active-plan-delete" id="activePlanDelete" aria-label="Delete active plan" title="Delete plan"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg></button></div><div class="active-plan-editor" id="activePlanEditor" hidden><label class="sr-only" for="activePlanInput">Plan name</label><input id="activePlanInput" type="text" maxlength="80"><button type="button" class="button" id="activePlanSave">Save</button><button type="button" class="button" id="activePlanCancel">Cancel</button></div><details class="active-plan-create" id="activePlanCreate"><summary><span aria-hidden="true">+</span> Create new plan</summary><div class="active-plan-create-content"><label for="calculatorNewPlanName">Plan name</label><input id="calculatorNewPlanName" type="text" maxlength="80" placeholder="Name your new plan"><div class="active-plan-create-actions"><button type="button" class="button" id="newPlanBlank">Blank plan</button><button type="button" class="button" id="newPlanDuplicate">From current</button></div><p class="small">Blank plans start with zero balance, interest and EMI. A copy includes the current plan and its events.</p><p class="planning-warning" id="calculatorPlanMessage" role="alert"></p></div></details><label class="plan-picker" for="calculatorPlanSelect">Select loan plan<select id="calculatorPlanSelect" aria-label="Select loan plan"></select></label><span class="active-plan-status" id="storageStatus"></span></section>`;
  column.append(controls);
  controls.insertAdjacentHTML('afterend','<section class="card workspace-card no-loan-plan" id="noLoanPlan" hidden><h3>No Loan Plan</h3><p>Try creating a new loan plan.</p><button type="button" class="button" id="createFirstPlan">Create new plan</button></section>');
  syncPlanSelectors();
  document.getElementById('calculatorPlanSelect').onchange=e=>{document.getElementById('activePlanEditor').hidden=true;loadPlan(e.target.value);showPage('calculator')};
  document.getElementById('activePlanName').textContent = activePlan()?.name || 'No Loan Plan';
  document.getElementById('storageStatus').textContent = storageWarning || 'Saved on this device';
  const activeEditor = document.getElementById('activePlanEditor'), activeInput = document.getElementById('activePlanInput');
  document.getElementById('activePlanEdit').onclick = () => { activeInput.value=activePlan().name;activeEditor.hidden=false;activeInput.focus();activeInput.select(); };
  document.getElementById('activePlanCancel').onclick = () => { activeEditor.hidden=true;document.getElementById('activePlanEdit').focus(); };
  document.getElementById('activePlanSave').onclick = () => {
    const name=activeInput.value.trim(), status=document.getElementById('storageStatus');
    if(!name){status.textContent='Enter a plan name.';status.classList.add('planning-warning');activeInput.focus();return}
    activePlan().name=name;save();document.getElementById('activePlanName').textContent=name;
    status.textContent=storageWarning||'Saved on this device';status.classList.toggle('planning-warning',!!storageWarning);
    activeEditor.hidden=true;document.getElementById('activePlanEdit').focus();
  };
  activeInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();document.getElementById('activePlanSave').click()}else if(e.key==='Escape'){e.preventDefault();document.getElementById('activePlanCancel').click()}};
  document.getElementById('createFirstPlan').onclick=()=>{document.querySelector('#calculatorPage .active-plan-card').hidden=false;document.getElementById('noLoanPlan').hidden=true;const section=document.getElementById('activePlanCreate');section.open=true;document.getElementById('calculatorNewPlanName').focus()};
  function createCalculatorPlan(duplicate){
    const input=document.getElementById('calculatorNewPlanName'),message=document.getElementById('calculatorPlanMessage'),name=input.value.trim();
    if(!name){message.textContent='Enter a name for the new plan.';input.focus();return}
    if(duplicate&&!activePlan()){message.textContent='Create a blank plan first.';return}
    const data=current();if(!duplicate){data.principal=0;data.rate=0;data.emi=0;data.actions={};}
    const plan={id:uid(),name,data};store.plans.push(plan);
    if(!save()){store.plans.pop();syncPlanSelectors();if(!activePlan()){document.querySelector('#calculatorPage .active-plan-card').hidden=false;document.getElementById('noLoanPlan').hidden=true}message.textContent=storageWarning;return}
    loadPlan(plan.id);input.value='';message.textContent='';document.getElementById('activePlanCreate').open=false;showPage('calculator');
  }
  document.getElementById('newPlanBlank').onclick=()=>createCalculatorPlan(false);
  document.getElementById('newPlanDuplicate').onclick=()=>createCalculatorPlan(true);
  document.getElementById('activePlanDelete').onclick=()=>{
    const plan=activePlan();if(!plan)return;const root=document.getElementById('modalRoot');
    root.innerHTML=`<div class="modalback"><section class="card modal proposal-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="deletePlanTitle" aria-describedby="deletePlanDescription"><div class="eyebrow">Delete plan</div><h2 id="deletePlanTitle">Delete ${esc(plan.name)}?</h2><p class="small" id="deletePlanDescription">This permanently deletes the plan and its saved events. This cannot be undone.</p><div class="proposal-confirm-actions"><button type="button" class="button" id="cancelPlanDelete">Cancel</button><button type="button" class="button event-removal-confirm" id="confirmPlanDelete">Delete plan</button></div></section></div>`;
    const close=(restore=true)=>{document.removeEventListener('keydown',onKey);root.innerHTML='';if(restore)document.getElementById('activePlanDelete').focus()};
    const onKey=e=>{if(e.key==='Escape'){e.preventDefault();close()}};document.addEventListener('keydown',onKey);
    document.getElementById('cancelPlanDelete').onclick=()=>close();root.querySelector('.modalback').onclick=e=>{if(e.target===e.currentTarget)close()};
    document.getElementById('confirmPlanDelete').onclick=()=>{
      const oldPlans=store.plans.slice(),oldId=store.activeId;store.plans=store.plans.filter(p=>p.id!==plan.id);store.activeId=store.plans[0]?.id||null;
      if(!save()){store.plans=oldPlans;store.activeId=oldId;syncPlanSelectors();document.getElementById('deletePlanDescription').textContent=storageWarning;return}
      selected.delete(plan.id);sessionDrafts.delete(plan.id);sessionEventOrigins.delete(plan.id);draft=null;draftSource=null;document.getElementById('activePlanEditor').hidden=true;
      if(activePlan())Object.assign(state,copy(activePlan().data));else Object.assign(state,{principal:0,rate:0,emi:0,actions:{},open:false,pinned:false,summaryCollapsed:true});
      document.getElementById('drawer').classList.remove('open');state.open=false;state.pinned=false;update(false);close(false);syncPlanSelectors();
      if(!activePlan())document.getElementById('createFirstPlan').focus();else document.getElementById('calculatorPlanSelect').focus();
    };
    document.getElementById('cancelPlanDelete').focus();
  };
  function money(value, currency) { return new Intl.NumberFormat(amountLocale(), {style:'currency', currency, maximumFractionDigits:2, useGrouping:amountGrouping!=='none'}).format(value || 0); }
  function planDate(plan, offset) { const d = new Date(plan.year, plan.month + offset, 1); return `${months[d.getMonth()]} ${d.getFullYear()}`; }
  function eventsOf(plan) {
    return Object.entries(plan.actions || {}).flatMap(([month, a]) => Object.keys(types).filter(type => a[type] != null).map(type => ({month:Number(month), type, value:Number(a[type]), name:a.names?.[type] || types[type]}))).sort((a,b)=>a.month-b.month || ['disbursement','down','rate','emi'].indexOf(a.type)-['disbursement','down','rate','emi'].indexOf(b.type));
  }
  function openJourney(source) {
    journeySource = source;
    showPage('journey');
  }
  function renderJourney() {
    const plan = journeySource === 'planning' && draft ? copy(draft) : current();
    const info = summary(plan), result = info.result, events = eventsOf(plan), rows = result.rows;
    const label = journeySource === 'planning' ? 'Planner proposal' : 'Saved plan';
    const cash = value => esc(money(value, plan.currency));
    const title = esc(activePlan()?.name || 'Your loan');
    const illustrations = {
      down:'<path d="M12 3v12m-5-5 5 5 5-5M4 19h16"/>',
      disbursement:'<path d="M12 21V9m-5 5 5-5 5 5M4 5h16"/>',
      emi:'<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M4 10h16M8 15h3"/>',
      rate:'<circle cx="7" cy="7" r="2"/><circle cx="17" cy="17" r="2"/><path d="M6 18 18 6"/>'
    };
    const descriptions = {down:'An extra payment reduces the balance.',disbursement:'Additional funds add to the balance.',emi:'The scheduled monthly payment changes.',rate:'A new annual interest rate takes effect.'};
    const graphPoints = rows.length ? rows.map((row,i)=>`${(i/Math.max(1,rows.length-1)*100).toFixed(2)},${(48-42*row.balance/Math.max(1,plan.principal+result.totalDisb)).toFixed(2)}`).join(' ') : '';
    const milestones = events.map((event,index)=>{
      const row=rows[event.month], temporary=journeySource==='planning' && isTemporaryEvent(event.month,event.type);
      const value=event.type==='rate'?`${num(event.value)}% p.a.`:cash(event.value);
      return `<article class="journey-milestone journey-reveal" style="--milestone-index:${index%2}"><div class="journey-milestone-marker" aria-hidden="true"><svg viewBox="0 0 24 24">${illustrations[event.type]}</svg></div><div class="journey-milestone-content"><div class="journey-milestone-top"><span>${esc(planDate(plan,event.month))} &middot; Month ${event.month+1}</span>${temporary?'<span class="journey-temporary">Temporary proposal</span>':''}</div><div class="journey-milestone-type">${esc(types[event.type])}</div><h3>${esc(event.name)}</h3><p>${descriptions[event.type]}</p><div class="journey-milestone-numbers"><div><span>Planned change</span><strong>${value}</strong></div>${row?`<div><span>Projected month-end balance</span><strong>${cash(row.balance)}</strong></div>`:'<div><span>Schedule</span><strong>Not reached in forecast</strong></div>'}</div></div></article>`;
    }).join('');
    journeyPage.innerHTML = `<div class="journey-topbar"><button type="button" class="journey-back" id="journeyBack"><span aria-hidden="true">&#8592;</span> Back to ${journeySource==='planning'?'planner':'calculator'}</button><span class="journey-source">${label}</span></div>
      <section class="journey-hero journey-reveal"><div class="journey-hero-copy"><div class="journey-kicker"><span></span> YOUR MONEY. YOUR STORY.</div><h1>Every payment<br><em>moves you forward.</em></h1><p>A closer look at <strong>${title}</strong> &mdash; the choices, changes and milestones shaping your path.</p><div class="journey-hero-actions"><a href="#journey-start" class="journey-primary">Ready Set Go <span aria-hidden="true">&#8594;</span></a><span class="journey-estimate">A projected story, not payment history</span></div></div><div class="journey-art" aria-hidden="true"><div class="journey-orbit orbit-one"></div><div class="journey-orbit orbit-two"></div><div class="journey-art-core"><svg viewBox="0 0 160 160"><circle cx="80" cy="80" r="58"/><path d="M40 105h80M50 93V77m18 16V65m18 28V72m18 21V47M46 68l22-17 18 7 25-23m-10 0h10v10"/></svg></div><span class="journey-float journey-float-one">&#10022;</span><span class="journey-float journey-float-two">&#9825;</span><span class="journey-float journey-float-three">&#8599;</span></div></section>
      <section class="journey-chapter journey-start journey-reveal" id="journey-start"><div class="journey-chapter-number">01 / THE BEGINNING</div><div class="journey-two-col"><div><h2>A plan starts<br><em>with a first step.</em></h2><p>Every meaningful journey begins with understanding where you stand. Here is the starting point you chose.</p></div><div class="journey-start-card"><span class="journey-card-label">STARTING OUTSTANDING</span><strong>${cash(plan.principal)}</strong><div class="journey-start-details"><div><span>Starting EMI</span><b>${cash(plan.emi)} <small>/ month</small></b></div><div><span>Starting interest</span><b>${num(plan.rate)}% <small>p.a.</small></b></div><div><span>First EMI</span><b>${esc(planDate(plan,0))}</b></div></div></div></div></section>
      ${!info.complete?`<section class="journey-alert journey-reveal" role="status"><strong>We need a little more to complete this story.</strong><p>${esc(result.error || 'Add valid loan details to see the forecast.')}</p><button type="button" class="journey-back journey-fix">Return to ${journeySource==='planning'?'planner':'calculator'}</button></section>`:`<section class="journey-chapter journey-forecast journey-reveal"><div class="journey-chapter-number">02 / THE ROAD AHEAD</div><div class="journey-two-col"><div><h2>Small steps.<br><em>Real momentum.</em></h2><p>Month by month, your repayments shape the path ahead. Scheduled changes are included in this forecast.</p><div class="journey-metrics"><div><strong>${info.months}</strong><span>projected months</span></div><div><strong>${esc(info.payoff)}</strong><span>estimated payoff</span></div></div></div><div class="journey-chart-card"><div class="journey-chart-title"><span>PROJECTED BALANCE</span><span>THE ROAD AHEAD</span></div><svg viewBox="0 0 100 55" preserveAspectRatio="none" role="img" aria-label="Projected outstanding balance over the life of the loan"><path d="M0 48H100M0 27H100M0 6H100" class="journey-chart-grid"/><polyline points="${graphPoints}" class="journey-chart-line"/></svg><div class="journey-chart-labels"><span>${esc(planDate(plan,0))}</span><span>${esc(info.payoff)}</span></div></div></div></section>`}
      <section class="journey-chapter journey-events"><div class="journey-chapter-number">03 / YOUR MILESTONES</div><div class="journey-reveal"><h2>The moments that<br><em>change the picture.</em></h2><p>Each decision becomes part of the story. Explore your events in the order they are planned.</p></div><div class="journey-timeline">${milestones || '<div class="journey-empty journey-reveal"><span aria-hidden="true">&#10022;</span><strong>A clean road ahead.</strong><p>There are no scheduled changes yet. Add an event in the planner to see it become a milestone here.</p></div>'}</div></section>
      ${info.complete?`<section class="journey-finale journey-reveal"><div class="journey-finale-spark" aria-hidden="true">&#10022;</div><div class="journey-chapter-number">04 / THE DESTINATION</div><h2>Imagine the moment<br><em>you reach zero.</em></h2><p>Based on this plan, your projected final payment is in <strong>${esc(info.payoff)}</strong>. Every choice along the way has helped shape this estimate.</p><div class="journey-finale-stats"><div><span>Total interest</span><strong>${cash(result.totalInterest)}</strong></div><div><span>Total paid, including down payments</span><strong>${cash(result.totalEmi+result.totalDown)}</strong></div><div><span>Down payments</span><strong>${cash(result.totalDown)}</strong></div><div><span>Additional disbursements</span><strong>${cash(result.totalDisb)}</strong></div><div><span>EMI principal</span><strong>${cash(result.totalEmi-result.totalInterest)}</strong></div></div><p class="journey-disclaimer">This is an estimate based on your entered details and scheduled events. Actual lender calculations, fees and dates may differ.</p><button type="button" class="journey-primary journey-fix">Back to your ${journeySource==='planning'?'planner':'calculator'} <span aria-hidden="true">&#8599;</span></button></section>`:''}`;
    journeyPage.querySelectorAll('#journeyBack,.journey-fix').forEach(button=>button.onclick=()=>showPage(journeySource));
    const reveals=journeyPage.querySelectorAll('.journey-reveal');
    if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const observer=new IntersectionObserver((entries,obs)=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('is-visible');obs.unobserve(entry.target)}}),{threshold:0.08});
      reveals.forEach(item=>observer.observe(item));
    } else reveals.forEach(item=>item.classList.add('is-visible'));
  }
  function setEvent(plan, month, type, value, name) {
    const a = plan.actions[month] || {};
    a[type] = value;
    a.names ||= {};
    if (name.trim()) a.names[type] = name.trim(); else delete a.names[type];
    if (!Object.keys(a.names).length) delete a.names;
    plan.actions[month] = a;
  }
  function removeEvent(plan, month, type) {
    const a = plan.actions[month]; if (!a) return;
    delete a[type]; if (a.names) { delete a.names[type]; if (!Object.keys(a.names).length) delete a.names; }
    if (!Object.keys(a).length) delete plan.actions[month];
  }
  function resetDraft() { sessionDrafts.delete(store.activeId); sessionEventOrigins.delete(store.activeId); draft = current(); draftSource = store.activeId; }
  window.clearPlanningProposal = () => { sessionDrafts.delete(store.activeId); draft=null; draftSource=null; if(activeView==='planning'){resetDraft();renderPlanning();} };
  function solvePayoff(plan,target){
    if(!(plan.principal>0))return {error:'Enter a positive outstanding balance in the calculator first.'};
    const events=eventsOf(plan), last=events.at(-1)?.month ?? -1;
    if(last>=target)return {error:'Choose '+planDate(plan,last)+' or later to include the last event, or move that event earlier.'};
    const trial={...plan};
    if(plan.actions[0]?.emi!=null){
      const result=calculate({...plan,emi:plan.actions[0].emi});
      return {error:'A first-month EMI event sets the payment to '+money(plan.actions[0].emi,plan.currency)+'. '+(!result.error && result.rows.length>last?'Projected payoff is '+planDate(plan,result.rows.length-1)+'. ':'')+'Edit or move that event to let the starting EMI change.'};
    }
    // Search whole paise. A high EMI can skip an event or leave too little for a down payment.
    let lo=1,hi=Number.MAX_SAFE_INTEGER,best=null;
    while(lo<=hi){
      const mid=lo+Math.floor((hi-lo)/2);
      trial.emi=mid/100;
      const r=calculate(trial);
      if(r.excessDown || (!r.error && r.rows.length<=last)){
        hi=mid-1;
      }else if(r.error || r.rows.length>target){
        lo=mid+1;
      }else{
        best={emi:trial.emi,months:r.rows.length,count:events.length};
        hi=mid-1;
      }
    }
    return best || {error:'No starting EMI can meet this deadline while keeping every event. Try a later month or adjust scheduled EMI changes and down payments.'};
  }
  function summary(plan) {
    const result = calculate(plan);
    const orphan = eventsOf(plan).find(e => e.month >= result.rows.length);
    if (!result.error && orphan) { result.error = `An event in ${planDate(plan,orphan.month)} is after the calculated payoff. Move or remove it before comparing.`; result.issue={kind:'after-payoff',event:orphan}; }
    const complete = !result.error && result.rows.length > 0;
    return {result, complete, months:result.rows.length, payoff:complete ? planDate(plan,result.rows.length-1) : 'Not determined', interest:result.totalInterest || 0, total:(result.totalEmi || 0)+(result.totalDown || 0)};
  }
  const graphOptions = {balance:'Outstanding balance', interest:'Monthly interest', totalInterest:'Cumulative interest', rate:'Interest rate', emi:'Scheduled EMI'};
  function balanceChart(data, palette, metric='balance') {
    const first=Math.min(...data.map(x=>x.plan.data.year*12+x.plan.data.month)),last=Math.max(...data.map(x=>x.plan.data.year*12+x.plan.data.month+x.info.months-1));
    let max=1;for(const item of data)for(const row of item.info.result.rows)max=Math.max(max,row[metric]||0);
    const W=700,H=230,L=metric==='rate'?58:Math.min(240,Math.max(58,graphAmount(max).length*6.2+12)),R=15,T=16,B=26,span=Math.max(1,last-first);
    let svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(graphOptions[metric])} over time">`;
    for(let i=0;i<=3;i++){const y=T+(H-T-B)*i/3;if(graphDisplay.horizontalGuides)svg+=`<line x1="${L}" y1="${y}" x2="${W-R}" y2="${y}" class="gridline"/>`;if(graphDisplay.yAxis)svg+=`<text x="${L-8}" y="${y+4}" text-anchor="end">${metric==='rate'?num(max*(1-i/3))+'%':graphAmount(max*(1-i/3))}</text>`}
    if(graphDisplay.verticalGuides)for(let i=0;i<=4;i++){const x=L+(W-L-R)*i/4;svg+=`<line x1="${x}" y1="${T}" x2="${x}" y2="${H-B}" class="gridline"/>`}
    if(graphDisplay.yAxis)svg+=`<line x1="${L}" y1="${T}" x2="${L}" y2="${H-B}" class="axisline"/>`;
    if(graphDisplay.xAxis)svg+=`<line x1="${L}" y1="${H-B}" x2="${W-R}" y2="${H-B}" class="axisline"/>`;
    data.forEach((x,i)=>{const start=x.plan.data.year*12+x.plan.data.month;const points=x.info.result.rows.map((r,j)=>`${L+(start+j-first)/span*(W-L-R)},${T+(1-r[metric]/max)*(H-T-B)}`).join(' ');svg+=`<polyline points="${points}" fill="none" stroke="${palette[i]}" stroke-width="${graphThickness}"/>`});
    if(graphDisplay.xAxis)svg+=`<text x="${L}" y="${H-5}">${months[first%12]} ${Math.floor(first/12)}</text><text x="${W-R}" y="${H-5}" text-anchor="end">${months[last%12]} ${Math.floor(last/12)}</text>`;
    return svg+'</svg>';
  }
  function proposalChanges() {
    const saved=eventsOf(state), proposed=eventsOf(draft);
    const key=e=>`${e.month}:${e.type}`;
    const savedByKey=new Map(saved.map(e=>[key(e),e])), proposedByKey=new Map(proposed.map(e=>[key(e),e]));
    const entries=[];
    for(const event of proposed){
      const before=savedByKey.get(key(event));
      if(!before)entries.push({kind:'Added',event});
      else if(before.value!==event.value||before.name!==event.name)entries.push({kind:'Updated',event,before});
    }
    for(const event of saved)if(!proposedByKey.has(key(event)))entries.push({kind:'Removed',event});
    return entries.sort((a,b)=>a.event.month-b.event.month || ['disbursement','down','rate','emi'].indexOf(a.event.type)-['disbursement','down','rate','emi'].indexOf(b.event.type));
  }
  function proposalValidation(plan, result) {
    if(!result.error)return '';
    const issue=result.issue, month=result.rows.length, action=plan.actions[month]||{};
    let suggestion='Review the outstanding balance, interest rate and EMI in the loan calculator.', review='calculator';
    let reviewMonth=month, reviewType='';
    if(issue?.kind==='after-payoff'){
      suggestion='Move or remove this event, or adjust the EMI so the loan remains active until the event month.';
      review='event';reviewMonth=issue.event.month;reviewType=issue.event.type;
    } else if(result.error.includes('down payment') && action.down!=null){
      const opening=month?result.rows[month-1].balance:Number(plan.principal)||0;
      suggestion=`Reduce the down payment to ${money(opening+(Number(action.disbursement)||0),plan.currency)} or less, or adjust the disbursement for this month.`;
      review='event';reviewType='down';
    } else if(result.error.includes('does not cover monthly interest')){
      const previous=month?result.rows[month-1]:null;
      const opening=previous?previous.balance:Number(plan.principal)||0;
      const balance=opening+(Number(action.disbursement)||0)-(Number(action.down)||0);
      const rate=action.rate!=null?Number(action.rate):previous?previous.rate:Number(plan.rate)||0;
      const interest=balance*rate/1200;
      suggestion=`Choose an EMI above ${money(interest,plan.currency)} for ${planDate(plan,month)}, or adjust the rate or balance before that month.`;
      const relevant=eventsOf(plan).filter(event=>event.month<=month && event.type==='emi').at(-1)
        || eventsOf(plan).filter(event=>event.month<=month && event.type==='rate').at(-1)
        || (action.disbursement!=null?eventsOf(plan).find(event=>event.month===month&&event.type==='disbursement'):null);
      if(relevant){review='event';reviewMonth=relevant.month;reviewType=relevant.type}else review='emi';
    } else if(result.error.includes('100 years')){
      suggestion='Increase the starting EMI or adjust later EMI changes to shorten the schedule.';review='emi';
    }
    const label=review==='event'?'Review event':review==='emi'?'Adjust starting EMI':'Open loan calculator';
    const related=review==='event'?eventsOf(plan).find(event=>event.month===reviewMonth&&event.type===reviewType):null;
    const relatedHtml=related?`<p class="preview-validation-related">Related event: <strong>${esc(related.name)}</strong> &middot; ${esc(types[related.type])} &middot; ${esc(planDate(plan,related.month))}</p>`:'';
    return `<div class="preview-validation" role="alert"><strong>Proposal needs attention</strong><p>${esc(result.error)}</p><p class="preview-validation-suggestion">${esc(suggestion)}</p>${relatedHtml}<button type="button" class="button preview-review" data-preview-review="${review}" data-review-month="${reviewMonth}" data-review-type="${esc(reviewType)}">${label}</button></div>`;
  }
  function invalidEventInput(scope=document.getElementById('draftEvents')) {
    if(!scope)return null;
    const rows=scope.matches?.('.draft-event')?[scope]:[...scope.querySelectorAll('.draft-event')];
    for(const row of rows){
      const month=row.querySelector('.event-month-number'),value=row.querySelector('.event-value-number');
      const monthValue=Number(month.value),amount=parseAmount(value.value);
      if(month.value===''||!Number.isInteger(monthValue)||monthValue<1||monthValue>1200||monthValue-1!==Number(row.dataset.month))return month;
      if(value.value.trim()===''||!Number.isFinite(amount)||amount<0||(row.dataset.type!=='rate'&&amount<=0))return value;
    }
    return null;
  }
  function syncPreviewInputWarning(){
    const warning=document.getElementById('previewInputIssue');if(!warning)return;
    warning.hidden=!invalidEventInput();
  }
  function requireValidEventInputs(scope){
    const input=invalidEventInput(scope);if(!input)return true;
    input.closest('.draft-event').open=true;input.scrollIntoView({block:'center',behavior:'smooth'});input.focus();
    draftError('Correct the event month or value before saving. The preview uses the last valid values.');return false;
  }
  function syncGoalUpdate(){
    const row=document.getElementById('goalUpdate');
    const value=parseAmount(document.getElementById('goalEmi').value);
    row.hidden=!Number.isFinite(value)||value<=0||value===Number(state.emi);
    row.querySelector('span').textContent=row.hidden?'':'Starting EMI '+money(state.emi,state.currency)+' \u2192 '+money(value,state.currency);
  }
  function renderPreview() {
    const target = document.getElementById('planningPreview'); if (!target || !draft || draftSource !== store.activeId) return;
    document.getElementById('goalResult')?.replaceChildren();
    const base = summary(current()), proposed = summary(draft), changes=proposalChanges();
    const emiChanged=Number(draft.emi)!==Number(state.emi), eventChanges=changes.length>0, changed=emiChanged||eventChanges;
    const previewPalette=document.documentElement.dataset.theme==='light'?['#694bc4','#087b6b']:['#b7a6ff','#63dec4'];
    let impact='';
    if(base.complete&&proposed.complete){
      const interestDiff=proposed.interest-base.interest, monthDiff=proposed.months-base.months;
      const interestLabel=Math.abs(interestDiff)<0.005?'No interest change':`${money(Math.abs(interestDiff),draft.currency)} ${interestDiff<0?'less':'more'} interest`;
      const timeLabel=monthDiff===0?'Same payoff month':`${Math.abs(monthDiff)} ${Math.abs(monthDiff)===1?'month':'months'} ${monthDiff<0?'earlier':'later'}`;
      impact=`<div class="impact-highlights"><div class="impact-highlight ${interestDiff<-.005?'favorable':interestDiff>.005?'unfavorable':'neutral'}"><span>Interest difference</span><strong>${esc(interestLabel)}</strong></div><div class="impact-highlight ${monthDiff<0?'favorable':monthDiff>0?'unfavorable':'neutral'}"><span>Payoff difference</span><strong>${esc(timeLabel)}</strong></div></div>`;
    } else impact='<p class="small preview-unavailable">Complete both schedules to see the impact differences.</p>';
    const emiSummary=emiChanged?`<li class="preview-change preview-change-emi"><div><strong>Starting EMI</strong><span>Updated</span></div><p>${esc(money(state.emi,draft.currency))} &rarr; ${esc(money(draft.emi,draft.currency))}</p></li>`:'';
    const eventSummary=changes.map(({kind,event,before})=>{
      const previous=before?`<small>Previously: ${esc(before.name)} &middot; ${esc(eventValueLabel(before.type,before.value))}</small>`:'';
      return `<li class="preview-change event-${event.type}"><div><strong>${esc(event.name)}</strong><span>${kind}</span></div><p>${esc(planDate(draft,event.month))} &middot; ${esc(types[event.type])} &middot; ${esc(eventValueLabel(event.type,event.value))}</p>${previous}</li>`;
    }).join('');
    const summaryHtml=changed?`<section class="preview-changes"><h4>What changed</h4><p class="small">Temporary changes compared with the saved plan.</p><ul>${emiSummary}${eventSummary}</ul></section>`:'<p class="small preview-no-changes">No unsaved changes. Add or edit an event to explore its impact.</p>';
    const currentInterest=base.complete?money(base.interest,draft.currency):'Not available',proposedInterest=proposed.complete?money(proposed.interest,draft.currency):'Not available';
    const previewChart = base.complete&&proposed.complete?`<div class="comparison-legend"><span><i class="dot" style="background:${previewPalette[0]}"></i>Current</span><span><i class="dot" style="background:${previewPalette[1]}"></i>Proposed</span></div><div class="comparison-chart">${balanceChart([{plan:{data:current()},info:base},{plan:{data:draft},info:proposed}],previewPalette)}</div><p class="small">Outstanding balance by calendar month.</p>`:'';
    target.innerHTML = `<div class="preview-head"><div><h3>Preview the impact</h3><p class="small">Updates automatically as you change the proposal.</p></div><div class="preview-status">${changed?'<span class="preview-unsaved">Unsaved changes</span>':''}</div></div>${previewChart}${proposalValidation(draft,proposed.result)}<div class="preview-validation" id="previewInputIssue" role="alert" hidden><strong>Event input needs attention</strong><p>Correct the month or value before saving. The preview uses the last valid event values.</p><button type="button" class="button preview-review" data-preview-review="input">Review input</button></div>${!base.complete?'<p class="planning-warning">The current plan needs a complete repayment schedule for a full comparison.</p>':''}<div class="preview-grid"><div><span>Payoff</span><strong>${esc(base.payoff)}</strong><small>Current</small></div><div><span>Payoff</span><strong>${esc(proposed.payoff)}</strong><small>Proposed</small></div><div><span>Interest</span><strong>${esc(currentInterest)}</strong><small>Current</small></div><div><span>Interest</span><strong>${esc(proposedInterest)}</strong><small>Proposed</small></div></div>${impact}${summaryHtml}`;
    target.onclick=e=>{
      const button=e.target.closest('[data-preview-review]');if(!button)return;
      if(button.dataset.previewReview==='input'){requireValidEventInputs();return}
      if(button.dataset.previewReview==='calculator'){document.getElementById('openCalculator').click();return}
      if(button.dataset.previewReview==='emi'){const input=document.getElementById('goalEmi');input.scrollIntoView({block:'center',behavior:'smooth'});input.focus();return}
      const row=[...document.querySelectorAll('#draftEvents .draft-event')].find(el=>el.dataset.month===button.dataset.reviewMonth&&el.dataset.type===button.dataset.reviewType);
      if(row){row.open=true;row.scrollIntoView({block:'center',behavior:'smooth'});row.querySelector('.event-value-number')?.focus()}
    };
    syncPreviewInputWarning();
    document.getElementById('proposalActions').hidden = !eventChanges;
    syncGoalUpdate();
    document.getElementById('discardDraft').hidden = !eventChanges;
    document.getElementById('proposalSaveNote').hidden = !eventChanges;
    const apply = document.getElementById('applyExisting');
    if (apply) apply.disabled = false;
    return {previewChart,base,proposed};
  }
  function isTemporaryEvent(month, type) {
    const proposed=draft.actions[month], saved=state.actions[month];
    if(!saved || saved[type]==null)return true;
    const proposedName=proposed.names?.[type]||types[type], savedName=saved.names?.[type]||types[type];
    return Number(proposed[type])!==Number(saved[type]) || proposedName!==savedName;
  }
  function updateTemporaryTag(row) {
    const tag=row.querySelector('.temporary-proposed');
    const temporary=isTemporaryEvent(Number(row.dataset.month),row.dataset.type);
    if(tag)tag.hidden=!temporary;
    const discard=row.querySelector('.event-discard'), save=row.querySelector('.event-save');if(discard)discard.hidden=!temporary;if(save)save.hidden=!temporary;
  }
  function eventValueLabel(type, value) {
    return type === 'rate' ? `${new Intl.NumberFormat('en-US',{maximumFractionDigits:4}).format(value)}% p.a.` : money(value,draft.currency);
  }
  function renderEvents() {
    const root = document.getElementById('draftEvents'); if (!root) return;
    const events = eventsOf(draft);
    root.innerHTML = events.length ? events.map(e => `<details class="draft-event event-${e.type}" data-month="${e.month}" data-type="${e.type}"><summary class="draft-event-summary"><span class="event-marker" aria-hidden="true"></span><span class="event-top"><span><strong>${esc(e.name)}</strong><span class="temporary-proposed" ${isTemporaryEvent(e.month,e.type)?'':'hidden'}>Temporary Proposed Event</span><span class="small">${esc(types[e.type])} &middot; ${esc(planDate(draft,e.month))}</span></span></span><span class="event-amount">${esc(eventValueLabel(e.type,e.value))}</span><svg class="event-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg></summary><div class="event-details"><label>Event name<input class="event-name" type="text" maxlength="80" value="${esc(e.name)}"></label><div class="event-edit"><label>Month number <input class="event-month-number" type="number" min="1" max="1200" value="${e.month+1}"><span class="event-month-date event-edit-month-date" aria-live="polite">${esc(planDate(draft,e.month))}</span></label><label>${e.type==='rate'?'Rate (% p.a.)':'Amount'} <input class="event-value-number" type="text" inputmode="decimal" value="${e.type==='rate'?e.value:formatAmountInput(e.value)}"></label></div><div class="event-sliders"><label>Move month<input class="range event-month-range" type="range" min="1" max="${Math.min(1200,Math.max(120,e.month+24))}" value="${e.month+1}"></label><label>Adjust ${e.type==='rate'?'rate':'amount'}<input class="range event-value-range" type="range" min="0" max="${e.type==='rate'?Math.max(25,e.value*2):Math.max(1000000,e.value*2)}" step="${e.type==='rate'?'0.01':'1000'}" value="${e.value}"></label></div><div class="event-actions"><button class="button event-delete" type="button" aria-label="Delete ${esc(e.name)}">Delete event</button><button type="button" class="button event-save" aria-label="Save proposed event ${esc(e.name)}" ${isTemporaryEvent(e.month,e.type)?'':'hidden'}>Save</button></div></div></details>`).join('') : '<div class="events-empty"><strong>No proposed events yet</strong><span>Add an event above to see it here, then expand it to edit or delete it.</span></div>';
  }
  function draftError(message) { const e=document.getElementById('draftError'); if(e)e.textContent=message; syncPreviewInputWarning(); }
  function confirmProposalSave(onSave, destination, proposal=draft) {
    const root=document.getElementById('modalRoot');
    const changed=eventsOf(proposal).filter(e=>{const saved=state.actions[e.month];return !saved || saved[e.type]==null || Number(saved[e.type])!==e.value || (saved.names?.[e.type]||types[e.type])!==e.name});
    const removed=eventsOf(state).filter(e=>proposal.actions[e.month]?.[e.type]==null);
    const changedCards=changed.map(e=>`<div class="proposal-confirm-event event-${e.type}"><span class="event-marker" aria-hidden="true"></span><span class="proposal-confirm-details"><strong>${esc(e.name)}</strong><span class="temporary-proposed">Temporary Proposed Event</span><span class="small">${esc(types[e.type])} &middot; ${esc(planDate(proposal,e.month))}</span></span><strong class="proposal-confirm-value">${esc(eventValueLabel(e.type,e.value))}</strong></div>`).join('');
    const removedCards=removed.map(e=>`<div class="proposal-confirm-event proposal-removed"><span class="event-marker" aria-hidden="true"></span><span class="proposal-confirm-details"><strong>${esc(e.name)}</strong><span class="proposal-removed-tag">Removed in proposal</span><span class="small">${esc(types[e.type])} &middot; ${esc(planDate(state,e.month))}</span></span><strong class="proposal-confirm-value">${esc(eventValueLabel(e.type,e.value))}</strong></div>`).join('');
    const emiChange=Number(proposal.emi)!==Number(state.emi)?`<p class="small proposal-confirm-emi">Starting EMI: ${esc(money(state.emi,state.currency))} &rarr; ${esc(money(proposal.emi,proposal.currency))}</p>`:'';
    root.innerHTML=`<div class="modalback proposal-confirm-backdrop"><section class="card modal proposal-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="proposalConfirmTitle" aria-describedby="proposalConfirmDescription"><div class="eyebrow">Review proposal</div><h2 id="proposalConfirmTitle">Save these changes?</h2><p class="small" id="proposalConfirmDescription">${destination==='emi'?'Only the starting EMI will change. Unsaved events stay in the planner.':'Only the listed event changes will be saved.'} Cancel keeps editing.</p><div class="proposal-confirm-list">${changedCards}${removedCards}${!changed.length&&!removed.length&&!emiChange?'<p class="small">There are no temporary event changes in this proposal.</p>':''}</div>${emiChange}<div class="proposal-confirm-actions"><button type="button" class="button" id="proposalCancel">Cancel</button><button type="button" class="button primary" id="proposalSave">Save</button></div></section></div>`;
    const previous=document.activeElement;
    function close(restore=true){document.removeEventListener('keydown',onKey);root.innerHTML='';if(restore&&previous?.isConnected)previous.focus();}
    function onKey(e){if(e.key==='Escape'){e.preventDefault();close();}}
    document.addEventListener('keydown',onKey);
    document.getElementById('proposalCancel').onclick=()=>close();
    document.getElementById('proposalSave').onclick=()=>{close(false);onSave();};
    root.querySelector('.proposal-confirm-backdrop').onclick=e=>{if(e.target===e.currentTarget)close();};
    document.getElementById('proposalCancel').focus();
  }
  function confirmEventRemoval({title, description, items, confirmLabel, onConfirm}) {
    const root=document.getElementById('modalRoot'), previous=document.activeElement;
    const cards=items.map(({event,tag,plan})=>`<div class="proposal-confirm-event event-${event.type}"><span class="event-marker" aria-hidden="true"></span><span class="proposal-confirm-details"><strong>${esc(event.name)}</strong><span class="${tag==='Temporary Proposed Event'?'temporary-proposed':'proposal-removed-tag'}">${esc(tag)}</span><span class="small">${esc(types[event.type])} &middot; ${esc(planDate(plan,event.month))}</span></span><strong class="proposal-confirm-value">${esc(eventValueLabel(event.type,event.value))}</strong></div>`).join('');
    root.innerHTML=`<div class="modalback proposal-confirm-backdrop"><section class="card modal proposal-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="removeConfirmTitle" aria-describedby="removeConfirmDescription"><div class="eyebrow">Review events</div><h2 id="removeConfirmTitle">${esc(title)}</h2><p class="small" id="removeConfirmDescription">${esc(description)}</p><div class="proposal-confirm-list">${cards}</div><div class="proposal-confirm-actions"><button type="button" class="button" id="eventRemovalCancel">Cancel</button><button type="button" class="button event-removal-confirm" id="eventRemovalConfirm">${esc(confirmLabel)}</button></div></section></div>`;
    function close(restore=true){document.removeEventListener('keydown',onKey);root.innerHTML='';if(restore&&previous?.isConnected)previous.focus()}
    function onKey(e){if(e.key==='Escape'){e.preventDefault();close()}}
    document.addEventListener('keydown',onKey);
    document.getElementById('eventRemovalCancel').onclick=()=>close();
    document.getElementById('eventRemovalConfirm').onclick=()=>{close(false);onConfirm()};
    root.querySelector('.proposal-confirm-backdrop').onclick=e=>{if(e.target===e.currentTarget)close()};
    document.getElementById('eventRemovalCancel').focus();
  }
  function renderPlanning() {
    const page = document.getElementById('planningPage');
    if(!activePlan()){page.innerHTML='<div class="card workspace-card no-loan-plan"><h3>No Loan Plan</h3><p>Try creating a new loan plan.</p><button type="button" class="button" id="planningCreatePlan">Create new plan</button></div>';document.getElementById('planningCreatePlan').onclick=()=>{showPage('calculator');document.getElementById('createFirstPlan').click()};return}
    const forecast=summary(draft);
    const monthSliderMax=Math.min(1200,Math.max(120,forecast.months+24));
    const goalMonth=new Date(draft.year,draft.month+Math.max(0,forecast.months-1,eventsOf(draft).at(-1)?.month ?? 0),1);
    page.innerHTML = `<div class="workspace-heading"><div><div class="eyebrow">Explore before you commit</div><h2>Interactive planner<span>.</span></h2><p class="small">Try changes to ${esc(activePlan().name)} without changing the saved plan.</p><label class="plan-picker planning-plan-picker" for="planningPlanSelect">Select loan plan<select id="planningPlanSelect" aria-label="Select loan plan"></select></label></div><div class="workspace-heading-actions"><button type="button" class="button page-shortcut" id="openCalculator"><svg class="nav-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2m4 0h2M8 15h2m4 0h2M8 18h2m4 0h2"/></svg>Loan calculator</button></div></div>${warning()}<div class="planning-layout"><div class="planning-column"><section class="card workspace-card"><div class="preview-head proposed-header"><div><h3>Proposed events</h3><p class="small">Events are listed in order. Temporary proposals are discarded unless saved.</p></div><div class="proposal-header-actions" id="proposalActions" hidden><button class="button" id="discardDraft">Discard all proposed events</button><button class="button primary" id="applyExisting">Save events</button></div></div><details class="add-event-form" id="newEventForm"><summary><span class="add-event-plus" aria-hidden="true">+</span><span class="add-event-heading"><strong>Add new event</strong><small>Explore a change to your loan</small></span><svg class="add-event-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></summary><div class="add-event-content"><div class="add-event-rule"><span class="add-event-rule-icon" aria-hidden="true">i</span><div><strong>One event of each type per month</strong><p>Events apply before the month&#39;s interest and EMI.</p></div></div><div class="event-edit"><label>Event type<select id="draftType"><option value="down">Down payment</option><option value="disbursement">Additional disbursement</option><option value="emi">EMI change</option><option value="rate">Interest rate change</option></select></label><label>Event name<input id="draftName" type="text" maxlength="80" placeholder="Optional"></label></div><div class="event-edit"><label>Month number<input id="draftMonth" type="number" min="1" max="1200" value="1" aria-describedby="draftMonthDate"><span class="event-month-date" id="draftMonthDate" aria-live="polite">${esc(planDate(draft,0))}</span><input class="range add-event-range" id="draftMonthRange" type="range" min="1" max="${monthSliderMax}" step="1" value="1" aria-label="Select event month" aria-valuetext="${esc(planDate(draft,0))}"><span class="limits add-event-range-limits"><span>${esc(planDate(draft,0))}</span><span id="draftMonthRangeEnd">${esc(planDate(draft,monthSliderMax-1))}</span></span></label><label><span id="draftValueLabel">Amount</span><input id="draftValue" type="text" inputmode="decimal" placeholder="Enter an amount"><span class="add-event-range-spacer" aria-hidden="true"></span><input class="range add-event-range" id="draftValueRange" type="range" min="0" max="1000000" step="1000" value="0" aria-label="Adjust event amount"><span class="limits add-event-range-limits"><span id="draftValueRangeStart">0</span><span id="draftValueRangeEnd"></span></span></label></div><div class="add-event-preview" aria-live="polite"><div class="add-event-preview-label"><span>Event summary</span><span>Temporary until saved</span></div><div class="add-event-preview-details"><div><strong id="draftSummaryName"></strong><span id="draftSummaryType"></span></div><div><span id="draftSummaryMonth"></span><strong id="draftSummaryValue"></strong></div></div><p class="add-event-type-help" id="draftTypeHelp"></p></div><div class="add-event-footer"><span class="small">Review your changes in the preview.</span><button class="button primary" id="addDraftEvent"><span aria-hidden="true">+</span> Add event</button></div></div></details><p class="planning-warning" id="draftError" role="alert"></p><div id="draftEvents"></div><p class="small save-proposal-note" id="proposalSaveNote" hidden>Save events updates only scheduled events. Use Update EMI below to change the starting EMI.</p><p class="small" id="applyMessage" aria-live="polite"></p></section><section class="card workspace-card"><h3>Plan a payoff goal</h3><p class="small">Estimate the starting EMI needed to pay off by a chosen month, including scheduled events. Existing EMI-change events remain in effect.</p><div class="event-edit"><label>Target payoff month<input id="goalDate" type="month" value="${goalMonth.getFullYear()}-${String(goalMonth.getMonth()+1).padStart(2,'0')}"></label><label>Or try a monthly EMI<input id="goalEmi" type="text" inputmode="decimal" value="${formatAmountInput(draft.emi)}"></label></div><div class="planning-actions goal-actions"><button class="button" id="findGoal">Suggest EMI</button><button class="button" id="tryEmi">Preview EMI</button></div><div class="small" id="goalResult" aria-live="polite"></div><div id="goalUpdate" hidden><span class="small"></span><button type="button" class="button primary" id="updateEmi">Update EMI</button></div></section></div><div class="planning-column"><section class="card workspace-card"><div id="planningPreview"></div></section></div></div>`;
    syncPlanSelectors();
    document.getElementById('openCalculator').onclick = () => showPage('calculator');
    document.getElementById('openCalculator').insertAdjacentHTML('afterend', '<button type="button" class="button journey-launch" id="plannerJourney"><span aria-hidden="true">&#10022;</span> Loan journey</button>');
    document.getElementById('plannerJourney').onclick = () => openJourney('planning');
    document.getElementById('planningPlanSelect').onchange=e=>{loadPlan(e.target.value);renderPlanning()};
    renderEvents(); renderPreview();
    document.getElementById('discardDraft').onclick=()=>{const changed=eventsOf(draft).filter(e=>isTemporaryEvent(e.month,e.type)).map(event=>({event,tag:'Temporary Proposed Event',plan:draft}));const removed=eventsOf(state).filter(e=>draft.actions[e.month]?.[e.type]==null).map(event=>({event,tag:'Removal will be undone',plan:state}));confirmEventRemoval({title:'Discard all proposed events?',description:'Temporary event changes will be discarded and removed saved events will be restored. Your proposed starting EMI will be kept.',items:[...changed,...removed],confirmLabel:'Discard all',onConfirm:()=>{draft.actions=copy(state.actions);sessionEventOrigins.delete(store.activeId);renderPlanning();document.querySelector('#newEventForm > summary').focus()}})};
    const monthInput=document.getElementById('draftMonth'),monthRange=document.getElementById('draftMonthRange'),valueInput=document.getElementById('draftValue'),valueRange=document.getElementById('draftValueRange'),nameInput=document.getElementById('draftName');
    function syncNewEventPreview(){
      const type=document.getElementById('draftType').value,rate=type==='rate',month=Number(monthInput.value),raw=valueInput.value.trim(),value=parseAmount(raw);
      const validMonth=monthInput.value!==''&&Number.isInteger(month)&&month>=1&&month<=1200,validValue=raw!==''&&Number.isFinite(value)&&value>=0&&(rate||value>0);
      document.getElementById('draftSummaryName').textContent=nameInput.value.trim()||types[type];
      document.getElementById('draftSummaryType').textContent=types[type];
      document.getElementById('draftSummaryMonth').textContent=validMonth?planDate(draft,month-1):'Choose a valid month';
      document.getElementById('draftSummaryValue').textContent=validValue?(rate?`${new Intl.NumberFormat('en-US',{maximumFractionDigits:4}).format(value)}% p.a.`:money(value,draft.currency)):(rate?'Enter an annual rate':'Enter an amount');
      document.getElementById('draftTypeHelp').textContent={down:'A one-time payment reduces the outstanding balance.',disbursement:'Additional funds increase the outstanding balance.',emi:'The monthly EMI changes from the selected month.',rate:'The annual interest rate changes from the selected month.'}[type];
    }
    function syncNewEventMonth(){
      const value=Number(monthInput.value),valid=monthInput.value!==''&&Number.isInteger(value)&&value>=1&&value<=1200;
      document.getElementById('draftMonthDate').textContent=valid?planDate(draft,value-1):'Enter a month number from 1 to 1200.';
      if(valid){if(value>Number(monthRange.max))monthRange.max=String(value);monthRange.value=String(value);monthRange.setAttribute('aria-valuetext',planDate(draft,value-1));document.getElementById('draftMonthRangeEnd').textContent=planDate(draft,Number(monthRange.max)-1)}
      syncNewEventPreview();
    }
    function syncNewEventValue(){
      const rate=document.getElementById('draftType').value==='rate',raw=valueInput.value.trim(),value=raw===''?0:parseAmount(raw),valid=Number.isFinite(value)&&value>=0;
      const maximum=rate?Math.max(25,valid?value:0):Math.max(1000000,Number(draft.principal)||0,Number(draft.emi)||0,valid?value:0);
      valueRange.step=rate?'0.01':'1000';valueRange.max=String(maximum);valueRange.value=String(valid?value:0);
      valueRange.setAttribute('aria-label',rate?'Adjust annual interest rate':'Adjust event amount');
      valueRange.setAttribute('aria-valuetext',rate?`${num(Number(valueRange.value))}% per annum`:money(Number(valueRange.value),draft.currency));
      document.getElementById('draftValueLabel').textContent=rate?'Interest rate (% p.a.)':`Amount (${draft.currency})`;
      valueInput.placeholder=rate?'Enter an annual rate':'Enter an amount';
      document.getElementById('draftValueRangeStart').textContent=rate?'0%':money(0,draft.currency);
      document.getElementById('draftValueRangeEnd').textContent=rate?`${num(maximum)}% p.a.`:money(maximum,draft.currency);
      syncNewEventPreview();
    }
    nameInput.oninput=syncNewEventPreview;
    monthInput.oninput=syncNewEventMonth;
    monthRange.oninput=()=>{monthInput.value=monthRange.value;syncNewEventMonth()};
    valueInput.oninput=e=>{if(document.getElementById('draftType').value!=='rate')formatAmountEditing(e.target);syncNewEventValue()};
    valueRange.oninput=()=>{valueInput.value=document.getElementById('draftType').value==='rate'?String(Number(valueRange.value)):formatAmountInput(valueRange.value);syncNewEventValue()};
    document.getElementById('draftType').onchange=()=>{valueInput.value=document.getElementById('draftType').value==='rate'?valueInput.value.replace(/,/g,''):formatAmountInput(valueInput.value);syncNewEventValue()};
    syncNewEventMonth();syncNewEventValue();
    document.getElementById('goalEmi').oninput=e=>{formatAmountEditing(e.target);syncGoalUpdate();document.getElementById('goalResult').replaceChildren()};
    document.getElementById('addDraftEvent').onclick=()=>{
      const type=document.getElementById('draftType').value, month=Number(document.getElementById('draftMonth').value)-1, raw=document.getElementById('draftValue').value, value=parseAmount(raw), name=document.getElementById('draftName').value;
      if(!Number.isInteger(month)||month<0||month>=1200||raw===''||!Number.isFinite(value)||value<0||(type!=='rate'&&value<=0)){draftError('Enter a valid month and a positive amount (zero is allowed for a rate).');return}
      if(draft.actions[month]?.[type]!=null){draftError('That action already exists in this month. Edit or move the existing event.');return}
      setEvent(draft,month,type,value,name||types[type]);draftError('');renderEvents();renderPreview();document.getElementById('newEventForm').open=false;document.getElementById('draftValue').value='';document.getElementById('draftName').value='';syncNewEventValue();
    };
    document.getElementById('draftEvents').oninput = e => {
      const row=e.target.closest('.draft-event'); if(!row)return;
      const month=Number(row.dataset.month),type=row.dataset.type,action=draft.actions[month]; if(!action)return;
      if(e.target.classList.contains('event-name')){action.names ||= {};action.names[type]=e.target.value;row.querySelector('.event-top strong').textContent=e.target.value||types[type];updateTemporaryTag(row);renderPreview();return}
      if(e.target.classList.contains('event-value-number')||e.target.classList.contains('event-value-range')){
        if(e.target.classList.contains('event-value-number')&&type!=='rate')formatAmountEditing(e.target);const value=parseAmount(e.target.value); if(e.target.value===''||!Number.isFinite(value)||value<0||(type!=='rate'&&value<=0)){draftError('Enter a valid value.');return}
        action[type]=value;updateTemporaryTag(row);row.querySelector('.event-amount').textContent=eventValueLabel(type,value);if(e.target.classList.contains('event-value-range'))row.querySelector('.event-value-number').value=type==='rate'?String(value):formatAmountInput(value);const range=row.querySelector('.event-value-range');if(value>Number(range.max))range.max=value*2;range.value=value;draftError('');renderPreview();
      }
      if(e.target.classList.contains('event-month-number')||e.target.classList.contains('event-month-range')){
        const next=Number(e.target.value)-1;if(e.target.value===''||!Number.isInteger(next)||next<0||next>=1200){row.querySelector('.event-edit-month-date').textContent='Enter a month number from 1 to 1200.';draftError('Choose a month between 1 and 1200.');return}row.querySelector('.event-edit-month-date').textContent=planDate(draft,next);
        if(next!==month&&draft.actions[next]?.[type]!=null){draftError('That action already exists in the selected month.');return}
        if(next!==month){const name=action.names?.[type]||'';const value=action[type];let origins=sessionEventOrigins.get(store.activeId);if(!origins){origins=new Map();sessionEventOrigins.set(store.activeId,origins)}const key=`${type}:${month}`, nextKey=`${type}:${next}`;const origin=origins.has(key)?origins.get(key):(state.actions[month]?.[type]!=null?month:null);origins.delete(key);origins.set(nextKey,origin);removeEvent(draft,month,type);setEvent(draft,next,type,value,name);row.dataset.month=next;}
        updateTemporaryTag(row);row.querySelector('.event-month-number').value=next+1;row.querySelector('.event-month-range').value=next+1;row.querySelector('.event-top .small').textContent=`${types[type]} · ${planDate(draft,next)}`;draftError('');renderPreview();
      }
    };
    document.getElementById('draftEvents').onclick=e=>{const button=e.target.closest('.event-delete, .event-discard, .event-save');if(!button)return;const row=button.closest('.draft-event'),month=Number(row.dataset.month),type=row.dataset.type;const origins=sessionEventOrigins.get(store.activeId),key=`${type}:${month}`;const origin=origins?.has(key)?origins.get(key):(state.actions[month]?.[type]!=null?month:null);if(button.classList.contains('event-save')){if(!requireValidEventInputs(row))return;const proposal=current();if(origin!==month && proposal.actions[month]?.[type]!=null){draftError('A saved event of this type already exists in that month. Resolve it before saving.');return}if(origin!=null && origin!==month)removeEvent(proposal,origin,type);const event=draft.actions[month];setEvent(proposal,month,type,event[type],event.names?.[type]||'');const result=summary(proposal);if(!result.complete){draftError(result.result.error||'Complete the loan details before saving this event.');return}draftError('');confirmProposalSave(()=>{state.actions=copy(proposal.actions);origins?.delete(key);update(false);renderEvents();renderPreview();document.getElementById('applyMessage').textContent='Event saved to the current plan.'},'existing',proposal);return}const event=eventsOf(draft).find(item=>item.month===month&&item.type===type);if(!event)return;const temporary=isTemporaryEvent(month,type);confirmEventRemoval({title:'Delete this event?',description:temporary&&origin==null?'This temporary event will be removed from the proposal.':'This event will be removed from the proposal. Select Save events to update the saved plan.',items:[{event,tag:temporary?'Temporary Proposed Event':'Saved event',plan:draft}],confirmLabel:'Delete event',onConfirm:()=>{removeEvent(draft,month,type);origins?.delete(key);renderEvents();renderPreview();document.querySelector('#newEventForm > summary').focus()}})};
    document.getElementById('tryEmi').onclick=()=>{
      const out=document.getElementById('goalResult');
      const value=parseAmount(document.getElementById('goalEmi').value);
      if(!Number.isFinite(value)||value<=0){out.textContent='Enter a positive monthly EMI.';return}
      if(!requireValidEventInputs()){out.textContent='Correct the highlighted event first.';return}
      draft.emi=value;
      const {previewChart,base,proposed}=renderPreview();
      if(!previewChart){
        out.textContent=proposed.result.error || 'Complete the saved plan to compare both balances. Proposed payoff is '+proposed.payoff+'.';
        return;
      }
      const same=base.result.rows.length===proposed.result.rows.length &&
        base.result.rows.every((row,i)=>Math.abs(row.balance-proposed.result.rows[i].balance)<0.005);
      out.innerHTML=`<strong>Projected payoff</strong><div>Current ${esc(base.payoff)} &middot; Proposed ${esc(proposed.payoff)}</div>
        ${previewChart}${same?'<div>Both balance curves overlap.</div>':''}`;
    };
    document.getElementById('goalDate').oninput=()=>document.getElementById('goalResult').replaceChildren();
    document.getElementById('findGoal').onclick=()=>{
      const out=document.getElementById('goalResult');
      const match=/^(\d{4})-(\d{2})$/.exec(document.getElementById('goalDate').value);
      if(!match){out.textContent='Choose a target payoff month.';return}
      const target=(Number(match[1])-draft.year)*12+Number(match[2])-draft.month;
      if(target<1||target>1200){out.textContent='Choose a target within 1,200 months starting from '+planDate(draft,0)+'.';return}
      if(!requireValidEventInputs()){out.textContent='Correct the highlighted event first.';return}
      const goal=solvePayoff(draft,target);
      if(goal.error){out.textContent=goal.error;return}
      draft.emi=goal.emi;
      document.getElementById('goalEmi').value=formatAmountInput(goal.emi);
      renderPreview();
      out.innerHTML='<strong>Suggested starting EMI &middot; '+esc(money(goal.emi,draft.currency))+'</strong><br>Projected payoff in '+esc(planDate(draft,goal.months-1))+' &middot; '+goal.count+' scheduled event'+(goal.count===1?'':'s')+' included. Select Update EMI to apply.';
    };
    document.getElementById('updateEmi').onclick=()=>{
      const value=parseAmount(document.getElementById('goalEmi').value);
      const out=document.getElementById('goalResult');
      if(!Number.isFinite(value)||value<=0||value===Number(state.emi))return;
      const proposal={...current(),emi:value};
      const check=summary(proposal);
      if(!check.complete){out.textContent='With the saved events, '+check.result.error+' Review your events before updating the EMI.';return}
      confirmProposalSave(()=>{
        state.emi=draft.emi=value;
        update(false);
        out.textContent=storageWarning || 'Starting EMI updated to '+money(value,state.currency)+'. Saved plan payoff: '+check.payoff+'.';
      },'emi',proposal);
    };
    document.getElementById('applyExisting').onclick=()=>{
      if(!requireValidEventInputs())return;
      const proposal={...current(),actions:copy(draft.actions)};
      const check=summary(proposal);
      if(!check.complete){draftError('With the saved starting EMI, '+check.result.error);document.getElementById('draftError').scrollIntoView({block:'nearest'});return}
      draftError('');
      confirmProposalSave(()=>{
        state.actions=proposal.actions;
        sessionEventOrigins.delete(store.activeId);
        update(false);
        renderEvents();
        document.getElementById('applyMessage').textContent=storageWarning || 'Events saved. The starting EMI is unchanged.';
      },'existing',proposal);
    };
  }
  const metricInfo = {
    principal:['Starting balance', (p,r)=>money(p.principal,p.currency)],
    emi:['Starting EMI',(p,r)=>money(p.emi,p.currency)],
    rate:['Starting interest rate',(p,r)=>`${num(p.rate)}% p.a.`],
    duration:['Duration',(p,r)=>r.complete?`${r.months} months`:'Not determined'],
    payoff:['Payoff month',(p,r)=>r.payoff],
    interest:['Total interest',(p,r)=>money(r.interest,p.currency)],
    total:['Total paid',(p,r)=>money(r.total,p.currency)],
    down:['Down payments',(p,r)=>money(r.result.totalDown||0,p.currency)],
    disb:['Additional disbursements',(p,r)=>money(r.result.totalDisb||0,p.currency)],
    events:['Scheduled events',(p,r)=>eventsOf(p).map(e=>`${planDate(p,e.month)}: ${e.name} (${types[e.type]})`).join('; ') || 'None']
  };
  try {
    const saved=JSON.parse(localStorage.getItem(COMPARISON_SETTINGS) || 'null');
    if(saved && Array.isArray(saved.graphs)){const valid=saved.graphs.filter(key=>Object.hasOwn(graphOptions,key));graphMetrics.clear();valid.forEach(key=>graphMetrics.add(key));}
    if(saved && Array.isArray(saved.criteria))selectedMetrics=new Set(saved.criteria.filter(key=>Object.hasOwn(metricInfo,key)));
    if(saved && Array.isArray(saved.order))comparisonOrder=[...new Set(saved.order.filter(id=>typeof id==='string'))];
  } catch (_) { /* Use the default comparison preferences. */ }
  function saveComparisonSettings(){
    try { localStorage.setItem(COMPARISON_SETTINGS,JSON.stringify({graphs:[...graphMetrics],criteria:[...selectedMetrics],order:comparisonOrder})); }
    catch (_) { storageWarning='Comparison preferences could not be saved in this browser.'; }
  }
  function renderCompare(){
    const page=document.getElementById('comparePage');
    page.innerHTML=`<div class="workspace-heading"><div><div class="eyebrow">See your options side by side</div><h2>Loan compare<span>.</span></h2><p class="small">Save plans on this device and select the ones you want to compare.</p></div></div>${warning()}<div class="compare-layout"><section class="card workspace-card"><div class="preview-head"><div><h3>Saved plans</h3><p class="small">Your active plan saves automatically.</p></div><div class="saved-plan-header-actions"><span class="plan-badge" id="selectedPlanCount">${selected.size} selected</span><button class="button new-plan-toggle" id="toggleCreatePlan" type="button" aria-expanded="false" aria-controls="createPlanForm"><span aria-hidden="true">+</span> New plan</button></div></div><div class="create-plan" id="createPlanForm" hidden><label>New plan name<input id="newPlanName" type="text" maxlength="80" placeholder="Enter a plan name"></label><div class="planning-actions"><button class="button primary" id="blankPlan">Create blank plan</button></div><p class="small">Enter the loan details before selecting this plan for comparison.</p><p class="planning-warning" id="planMessage" role="alert"></p></div><div class="saved-list" id="savedList"></div></section><section class="card workspace-card compare-results"><h3>Compare selected plans</h3><p class="small">Select two or more complete plans with the same currency. Start months may differ.</p><div class="comparison-criteria"><strong>Show criteria</strong><div>${Object.entries(metricInfo).map(([key,info])=>`<label><input type="checkbox" data-metric="${key}" ${selectedMetrics.has(key)?'checked':''}> ${esc(info[0])}</label>`).join('')}</div></div><label class="graph-metric-label" for="comparisonMetric">Graph parameter<select id="comparisonMetric"></select></label><div id="compareOutput"></div></section></div>`;
    renderSavedList();renderComparison();
    document.getElementById('toggleCreatePlan').onclick=e=>{const form=document.getElementById('createPlanForm');form.hidden=!form.hidden;e.currentTarget.setAttribute('aria-expanded',String(!form.hidden));if(!form.hidden)document.getElementById('newPlanName').focus();};
    page.querySelectorAll('[data-metric]').forEach(el=>el.onchange=()=>{if(el.checked)selectedMetrics.add(el.dataset.metric);else selectedMetrics.delete(el.dataset.metric);saveComparisonSettings();renderComparison()});
    updateGraphControls();
    document.getElementById('comparisonMetric').onchange=e=>{const next=e.target.value;if(!Object.hasOwn(graphOptions,next))return;const graphs=[...graphMetrics];if(graphs.length)graphs[0]=next;else graphs.push(next);graphMetrics.clear();graphs.forEach(metric=>graphMetrics.add(metric));saveComparisonSettings();updateGraphControls();renderComparison()};
    function createPlan(){
      const name=document.getElementById('newPlanName').value.trim(),message=document.getElementById('planMessage');
      if(!name){message.textContent='Enter a name for the new plan.';return}
      const data=current();data.principal=null;data.emi=null;data.rate=null;data.actions={};
      const p={id:uid(),name,data};store.plans.push(p);
      if(!save()){store.plans.pop();message.textContent=storageWarning;return}
      loadPlan(p.id);showPage('calculator');
    }
    document.getElementById('blankPlan').onclick=createPlan;
  }
  function updateGraphControls(){
    const select=document.getElementById('comparisonMetric');if(!select)return;
    const current=[...graphMetrics][0];
    select.innerHTML=(current?'':'<option value="" selected>Select a graph parameter</option>')+Object.entries(graphOptions).map(([key,label])=>`<option value="${key}" ${key===current?'selected':''} ${key!==current&&graphMetrics.has(key)?'disabled':''}>${esc(label)}</option>`).join('');
  }
  function renderSavedList(){
    const list=document.getElementById('savedList');if(!list)return;
    for (const p of store.plans) if (!summary(p.data).complete) selected.delete(p.id);
    document.getElementById('selectedPlanCount').textContent=`${selected.size} selected`;
    list.innerHTML=store.plans.map(p=>`<div class="saved-plan ${selected.has(p.id)?'selected':''}" data-id="${esc(p.id)}"><div class="saved-plan-top"><label class="plan-select"><input type="checkbox" class="plan-check" ${selected.has(p.id)?'checked':''} ${summary(p.data).complete?'':'disabled title="Complete loan details to compare"'}> <span class="sr-only">Compare ${esc(p.name)}</span></label><div class="saved-plan-details"><strong class="plan-name-display">${esc(p.name)}</strong><span class="small">${p.id===store.activeId?'Active &middot; ':''}${esc(p.data.currency)} &middot; ${eventsOf(p.data).length} events${summary(p.data).complete?'':' &middot; Complete loan details to compare'}</span></div><details class="plan-menu"><summary aria-label="Actions for ${esc(p.name)}" title="Plan actions"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></svg></summary><div class="plan-menu-options"><button class="plan-open">Open</button><button class="plan-rename">Rename</button><button class="plan-copy">Duplicate</button><button class="plan-delete">Delete</button></div></details></div><div class="plan-rename-editor" hidden><label>Plan name<input class="plan-name" value="${esc(p.name)}" maxlength="80"></label><div class="plan-rename-actions"><button class="button plan-rename-save">Save</button><button class="button plan-rename-cancel">Cancel</button></div></div></div>`).join('');
    list.onchange=e=>{
      if(!e.target.matches('.plan-check'))return;const id=e.target.closest('.saved-plan').dataset.id;
      if(e.target.checked)selected.add(id);else selected.delete(id);
      e.target.closest('.saved-plan').classList.toggle('selected',e.target.checked);document.getElementById('selectedPlanCount').textContent=`${selected.size} selected`;document.getElementById('planMessage').textContent='';renderComparison();
    };
    list.onkeydown=e=>{if(e.target.matches('.plan-name')&&e.key==='Enter'){e.preventDefault();e.target.closest('.saved-plan').querySelector('.plan-rename-save').click()}if(e.target.matches('.plan-name')&&e.key==='Escape'){e.preventDefault();e.target.closest('.saved-plan').querySelector('.plan-rename-cancel').click()}};
    list.onclick=e=>{
      const row=e.target.closest('.saved-plan');if(!row)return;
      if(!e.target.closest('button, input, label, summary, .plan-menu, .plan-rename-editor')){row.querySelector('.plan-check').click();return}
      const button=e.target.closest('button');if(!button)return;const p=store.plans.find(x=>x.id===row.dataset.id);if(!p)return;
      const menu=row.querySelector('.plan-menu');
      if(button.classList.contains('plan-open')){loadPlan(p.id);showPage('calculator');return}
      if(button.classList.contains('plan-rename')){menu.open=false;row.querySelector('.plan-rename-editor').hidden=false;const input=row.querySelector('.plan-name');input.focus();input.select();return}
      if(button.classList.contains('plan-rename-cancel')){row.querySelector('.plan-name').value=p.name;row.querySelector('.plan-rename-editor').hidden=true;menu.querySelector('summary').focus();return}
      if(button.classList.contains('plan-rename-save')){const name=row.querySelector('.plan-name').value.trim();if(!name){document.getElementById('planMessage').textContent='A plan name cannot be empty.';return}p.name=name;save();const activeLabel=document.getElementById('activePlanName');if(p.id===store.activeId&&activeLabel)activeLabel.textContent=name;renderCompare();return}
      if(button.classList.contains('plan-copy')){const cp={id:uid(),name:`${p.name} copy`,data:copy(p.data)};store.plans.push(cp);if(!save()){store.plans.pop();document.getElementById('planMessage').textContent=storageWarning;return}renderCompare();return}
      if(button.classList.contains('plan-delete')){
        if(!confirm(`Delete the saved plan "${p.name}" and its events?`))return;
        if(store.plans.length===1){document.getElementById('planMessage').textContent='Keep at least one plan. Reset it in the calculator if needed.';return}
        const wasActive=p.id===store.activeId;store.plans=store.plans.filter(x=>x.id!==p.id);selected.delete(p.id);sessionDrafts.delete(p.id);
        if(wasActive){store.activeId=store.plans[0].id;Object.assign(state,copy(store.plans[0].data));draft=null;draftSource=null;update(false)}
        save();renderCompare();
      }
    };
  }

  window.refreshPlanningGraphs = () => {
    if (activeView === 'planning') renderPreview();
    if (activeView === 'compare') renderComparison();
  };
  function renderComparison(){
    const out=document.getElementById('compareOutput');if(!out)return;
    const originalPlans=store.plans.filter(p=>selected.has(p.id));
    const orderedIds=[...comparisonOrder.filter(id=>originalPlans.some(p=>p.id===id)),...originalPlans.map(p=>p.id).filter(id=>!comparisonOrder.includes(id))];
    const plans=orderedIds.map(id=>originalPlans.find(p=>p.id===id));
    if(plans.length<2){out.innerHTML='<div class="compare-empty">Select at least two plans to compare their repayment details.</div>';return}
    if(new Set(plans.map(p=>p.data.currency)).size!==1){out.innerHTML='<p class="planning-warning" role="alert">Selected plans must use the same currency. Open a plan to change it before comparing.</p>';return}
    const data=plans.map(p=>({plan:p, info:summary(p.data)})),invalid=data.filter(x=>!x.info.complete);
    if(invalid.length){out.innerHTML=`<p class="planning-warning" role="alert">Complete each plan before comparing: ${invalid.map(x=>`${esc(x.plan.name)} (${esc(x.info.result.error || 'missing loan details')})`).join('; ')}</p>`;return}
    const palette=document.documentElement.dataset.theme==='light'?['#694bc4','#087b6b','#aa510c','#1765ac','#a53f70']:['#b7a6ff','#63dec4','#ffb77a','#83c1ff','#f28ec0'];
    const colors=data.map(x=>{const index=originalPlans.findIndex(p=>p.id===x.plan.id);if(index<palette.length)return palette[index];const hue=Math.round((index*137.508)%360),light=document.documentElement.dataset.theme==='light'?37+(Math.floor(index/12)%2)*8:68+(Math.floor(index/12)%2)*8;return `hsl(${hue} 70% ${light}%)`});
    const legends=data.map((x,i)=>`<span><i class="dot" style="background:${colors[i]}"></i>${esc(x.plan.name)}</span>`).join('');
    const cards=data.map((x,i)=>{
      const plan=x.plan.data;
      const metrics=[...selectedMetrics].map(key=>{
        if(key!=='events')return `<div><dt>${esc(metricInfo[key][0])}</dt><dd>${esc(metricInfo[key][1](plan,x.info))}</dd></div>`;
        const events=eventsOf(plan);
        const content=events.length?`<ul class="comparison-events">${events.map(e=>`<li class="comparison-event event-${e.type}"><div class="comparison-event-heading"><strong>${esc(e.name)}</strong><span class="comparison-event-date">${esc(planDate(plan,e.month))}</span></div><div class="comparison-event-meta"><span>${esc(types[e.type])}</span><strong>${esc(e.type==='rate'?num(e.value)+'% p.a.':money(e.value,plan.currency))}</strong></div></li>`).join('')}</ul>`:'<span class="comparison-events-empty">No scheduled events</span>';
        return `<div class="comparison-events-section"><dt class="sr-only">Scheduled events</dt><dd><details class="comparison-events-disclosure"><summary><span>Scheduled events</span><span class="comparison-event-count">${events.length}</span><svg class="comparison-events-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></summary>${content}</details></dd></div>`;
      }).join('')||'<div><dt>Choose criteria above.</dt></div>';
      return `<article class="comparison-card" draggable="true" data-comparison-plan="${esc(x.plan.id)}"><div class="comparison-card-heading"><h4><span class="comparison-drag-handle" aria-hidden="true" title="Drag to reorder">&#8942;&#8942;</span><i class="dot" style="background:${colors[i]}"></i>${esc(x.plan.name)}</h4><div class="comparison-order-buttons"><button type="button" data-move-plan="previous" aria-label="Move ${esc(x.plan.name)} earlier" title="Move earlier" ${i===0?'disabled':''}>&larr;</button><button type="button" data-move-plan="next" aria-label="Move ${esc(x.plan.name)} later" title="Move later" ${i===data.length-1?'disabled':''}>&rarr;</button></div></div><dl>${metrics}</dl></article>`;
    }).join('');
    const charts=[...graphMetrics].map(metric=>`<section class="comparison-graph-panel ${animateGraph===metric?'graph-enter':''}"><div class="comparison-graph-heading"><h4>${esc(graphOptions[metric])}</h4><button type="button" class="button remove-comparison-graph" data-remove-graph="${esc(metric)}" aria-label="Remove ${esc(graphOptions[metric])} graph" title="Remove graph">&times;</button></div><div class="comparison-chart">${balanceChart(data,colors,metric)}</div><p class="small">${esc(graphOptions[metric])} by calendar month.</p></section>`).join('');
    const available=Object.entries(graphOptions).filter(([key])=>!graphMetrics.has(key));
    const addControl=available.length?`<section class="add-comparison-graph"><div><strong>Add another graph</strong><p class="small">Compare another parameter alongside these graphs.</p></div><div class="comparison-graph-controls"><label class="graph-metric-label" for="additionalGraphMetric">Graph parameter<select id="additionalGraphMetric">${available.map(([key,label])=>`<option value="${key}">${esc(label)}</option>`).join('')}</select></label><button type="button" class="button primary" id="addComparisonGraph">+ Add graph</button></div></section>`:'';
    out.innerHTML=`<div class="comparison-legend">${legends}</div><p class="small">Each curve starts at its plan&#39;s first EMI month.</p><div class="comparison-graphs">${charts || '<p class="small">Choose a graph parameter above or add a graph below.</p>'}${addControl}</div><p class="small comparison-order-hint">Drag plan tiles to reorder them, or use the arrow buttons.</p><p class="sr-only" id="comparisonOrderStatus" aria-live="polite"></p><div class="comparison-cards">${cards}</div>`;
    animateGraph=null;
    function movePlan(id,targetId,after,focusDirection){
      if(id===targetId)return;const ids=plans.map(p=>p.id),from=ids.indexOf(id),target=ids.indexOf(targetId);if(from<0||target<0)return;
      const before=new Map([...out.querySelectorAll('[data-comparison-plan]')].map(card=>[card.dataset.comparisonPlan,card.getBoundingClientRect()]));
      const expanded=new Set([...out.querySelectorAll('[data-comparison-plan]')].filter(card=>card.querySelector('.comparison-events-disclosure')?.open).map(card=>card.dataset.comparisonPlan));
      ids.splice(from,1);const destination=ids.indexOf(targetId)+(after?1:0);ids.splice(destination,0,id);
      comparisonOrder=[...ids,...comparisonOrder.filter(other=>!ids.includes(other)&&store.plans.some(p=>p.id===other))];saveComparisonSettings();renderComparison();
      const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
      out.querySelectorAll('[data-comparison-plan]').forEach(card=>{const details=card.querySelector('.comparison-events-disclosure');if(details&&expanded.has(card.dataset.comparisonPlan))details.open=true});
      if(!reduceMotion)out.querySelectorAll('[data-comparison-plan]').forEach(card=>{const previous=before.get(card.dataset.comparisonPlan);if(!previous)return;const current=card.getBoundingClientRect(),x=previous.left-current.left,y=previous.top-current.top;if((x||y)&&card.animate)card.animate([{transform:`translate(${x}px, ${y}px)`,boxShadow:card.dataset.comparisonPlan===id?'0 12px 28px #0003':'none'},{transform:'translate(0, 0)',boxShadow:'none'}],{duration:420,easing:'cubic-bezier(.2,.75,.25,1)'})});
      const moved=store.plans.find(p=>p.id===id);document.getElementById('comparisonOrderStatus').textContent=`${moved?.name||'Plan'} moved to position ${destination+1} of ${ids.length}.`;
      if(focusDirection){const card=[...out.querySelectorAll('[data-comparison-plan]')].find(el=>el.dataset.comparisonPlan===id);const preferred=card?.querySelector(`[data-move-plan="${focusDirection}"]:not(:disabled)`);(preferred||card?.querySelector('[data-move-plan]:not(:disabled)'))?.focus();}
    }
    out.ondragstart=e=>{const card=e.target.closest('[data-comparison-plan]');if(!card)return;draggedComparisonPlan=card.dataset.comparisonPlan;card.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',draggedComparisonPlan)};
    out.ondragover=e=>{const card=e.target.closest('[data-comparison-plan]');if(!card||!draggedComparisonPlan||card.dataset.comparisonPlan===draggedComparisonPlan)return;e.preventDefault();e.dataTransfer.dropEffect='move';out.querySelectorAll('.drop-before,.drop-after').forEach(el=>el.classList.remove('drop-before','drop-after'));card.classList.add(e.clientX<card.getBoundingClientRect().left+card.getBoundingClientRect().width/2?'drop-before':'drop-after')};
    out.ondrop=e=>{const card=e.target.closest('[data-comparison-plan]');if(!card||!draggedComparisonPlan)return;e.preventDefault();const source=draggedComparisonPlan;draggedComparisonPlan=null;movePlan(source,card.dataset.comparisonPlan,e.clientX>=card.getBoundingClientRect().left+card.getBoundingClientRect().width/2)};
    out.ondragend=()=>{draggedComparisonPlan=null;out.querySelectorAll('.dragging,.drop-before,.drop-after').forEach(el=>el.classList.remove('dragging','drop-before','drop-after'))};
    out.onclick=e=>{const button=e.target.closest('button');if(!button)return;if(button.matches('[data-move-plan]')){const card=button.closest('[data-comparison-plan]'),index=plans.findIndex(p=>p.id===card.dataset.comparisonPlan),next=index+(button.dataset.movePlan==='previous'?-1:1);if(plans[next])movePlan(card.dataset.comparisonPlan,plans[next].id,next>index,button.dataset.movePlan);return}if(button.matches('[data-remove-graph]')){graphMetrics.delete(button.dataset.removeGraph);saveComparisonSettings();updateGraphControls();renderComparison()}else if(button.id==='addComparisonGraph'){const metric=document.getElementById('additionalGraphMetric').value;if(!metric||graphMetrics.has(metric))return;graphMetrics.add(metric);animateGraph=metric;saveComparisonSettings();updateGraphControls();renderComparison()}};
  }
})();
