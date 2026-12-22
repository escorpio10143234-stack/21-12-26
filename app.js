/* =========================================================
   Study · Tareas — Lógica de la app
   ========================================================= */

/* ---------- Estado / persistencia ---------- */
const KEY = 'studyhub:v1';
const DEFAULT = { tasks: [], settings: { theme:'dark' }, schedule: null };
let state = load();

function load(){
  try{
    const raw = JSON.parse(localStorage.getItem(KEY)||'{}');
    const merged = {...DEFAULT, ...raw};
    merged.settings = {...DEFAULT.settings, ...(raw.settings||{})};
    merged.tasks = (merged.tasks||[]).map(migrateTask);
    if(merged.schedule === undefined) merged.schedule = null;
    delete merged.sessions;
    return merged;
  }catch{ return structuredClone(DEFAULT); }
}
function save(){ localStorage.setItem(KEY, JSON.stringify(state)); }
function uid(){ return Math.random().toString(36).slice(2,9); }

function migrateTask(t){
  const out = {...t};
  if(out.subject === undefined) out.subject = out.category || '';
  if(out.description === undefined) out.description = '';
  if(out.dueDate === undefined) out.dueDate = null;
  if(out.status === undefined) out.status = 'todo';
  if(out.priority === undefined) out.priority = 'mid';
  if(out.createdAt === undefined) out.createdAt = Date.now();
  if(out.completedAt === undefined) out.completedAt = null;
  return out;
}

/* ---------- Constantes ---------- */
const DAYS = ['Lunes','Martes','Miércoles','Jueves','Viernes'];
const PERIODS = [1,2,3,4,5,6,7];
const RECESS_AFTER = [2,4];
const SUBJECT_OPTIONS = ['Matemáticas','Literatura','C. Sociales','Biología','Física','Química',
  'E. Física','Inglés','Filosofía','Música','A. Plásticas','Valores'];
const STATUSES = ['todo','doing','done'];

/* ---------- Toasts ---------- */
const toastContainer = document.getElementById('toastContainer');
function showToast(msg, icon='✅'){
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span class="icon">${icon}</span><span>${escapeHtml(msg)}</span>`;
  toastContainer.appendChild(t);
  setTimeout(()=>{ t.classList.add('out'); setTimeout(()=>t.remove(), 300); }, 3000);
}

/* ---------- Helpers ---------- */
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, c=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}
function validateDate(dayStr, monthStr){
  const day = parseInt(dayStr,10);
  const month = parseInt(monthStr,10);
  if(isNaN(day) || day<1 || day>31) return {ok:false, msg:'Día inválido (1-31)'};
  if(isNaN(month) || month<1 || month>12) return {ok:false, msg:'Mes inválido (1-12)'};
  return {ok:true, day, month};
}

/* ---------- Próximo día según horario ---------- */
function todayLocalIdx(){
  const jsDay = new Date().getDay();
  if(jsDay === 0 || jsDay === 6) return -1;
  return jsDay - 1;
}
function searchOrder(){
  const today = todayLocalIdx();
  if(today === -1) return [0,1,2,3,4];
  const out = [];
  for(let i=1;i<=5;i++) out.push((today + i) % 5);
  return out;
}
function nextClassForSubject(subject){
  if(!state.schedule || !subject){
    return { found:false, dayName:'', dayIdx:-1, period:99, rank:99 };
  }
  const s = state.schedule;
  const order = searchOrder();
  for(let rank=0; rank<order.length; rank++){
    const dayIdx = order[rank];
    const dayName = DAYS[dayIdx];
    const dayMap = s[dayName];
    if(!dayMap) continue;
    let bestP = Infinity;
    for(const p of PERIODS){
      if(dayMap[p] === subject && p < bestP) bestP = p;
    }
    if(bestP !== Infinity){
      return { found:true, dayName, dayIdx, period:bestP, rank };
    }
  }
  return { found:false, dayName:'', dayIdx:-1, period:99, rank:99 };
}
function dueTimestamp(task){
  if(!task.dueDate) return Infinity;
  const { day, month, year } = task.dueDate;
  if(!day || !month) return Infinity;
  const y = 2000 + (year || 27);
  return new Date(y, month-1, day).getTime();
}
function sortTasks(tasks){
  return [...tasks].sort((a,b)=>{
    const na = nextClassForSubject(a.subject);
    const nb = nextClassForSubject(b.subject);
    if(na.rank !== nb.rank) return na.rank - nb.rank;
    if(na.period !== nb.period) return na.period - nb.period;
    const fa = dueTimestamp(a), fb = dueTimestamp(b);
    if(fa !== fb) return fa - fb;
    return (a.createdAt||0) - (b.createdAt||0);
  });
}
function nextClassLabel(subject){
  const n = nextClassForSubject(subject);
  if(!n.found) return { text:'Sin horario', cls:'urgency-nohorario' };
  return {
    text:`Próx: ${n.dayName} · ${n.period}° periodo`,
    cls: n.rank===0 ? 'urgency-hoy' : (n.rank===1 ? 'urgency-manana' : 'urgency-proximo')
  };
}

/* ---------- Horario semanal ---------- */
const schedulePanel = document.getElementById('schedulePanel');
const scheduleView = document.getElementById('scheduleView');
const scheduleModal = document.getElementById('scheduleModal');
const scheduleEditorWrap = document.getElementById('scheduleEditorWrap');
const scheduleSaveBtn = document.getElementById('scheduleSaveBtn');
const scheduleCancelBtn = document.getElementById('scheduleCancelBtn');
const scheduleModalTitle = document.getElementById('scheduleModalTitle');
const scheduleModalSubtitle = document.getElementById('scheduleModalSubtitle');
let editorMode = 'onboarding';
let editorDraft = null;

function emptySchedule(){
  const s = {};
  DAYS.forEach(d=>{ s[d] = {}; PERIODS.forEach(p=>s[d][p] = ''); });
  return s;
}
function ensureScheduleShape(s){
  const out = {};
  DAYS.forEach(d=>{
    out[d] = {};
    PERIODS.forEach(p=>{ out[d][p] = (s && s[d] && s[d][p]) ? s[d][p] : ''; });
  });
  return out;
}

function renderScheduleView(){
  if(!state.schedule){ schedulePanel.style.display='none'; return; }
  schedulePanel.style.display='';
  const s = ensureScheduleShape(state.schedule);
  let html = '<table class="schedule-table"><thead><tr><th>Periodo</th>';
  DAYS.forEach(d=> html += `<th>${d}</th>`);
  html += '</tr></thead><tbody>';
  PERIODS.forEach(p=>{
    html += `<tr><td class="period">${p}</td>`;
    DAYS.forEach(d=>{
      const val = s[d][p] || '';
      html += `<td class="subject ${val?'':'empty'}">${val?escapeHtml(val):'—'}</td>`;
    });
    html += '</tr>';
    if(RECESS_AFTER.includes(p)) html += `<tr class="recess"><td colspan="${DAYS.length+1}">Recreo</td></tr>`;
  });
  html += '</tbody></table>';
  scheduleView.innerHTML = html;
}

function openScheduleEditor(mode){
  editorMode = mode;
  editorDraft = (mode==='edit' && state.schedule)
    ? ensureScheduleShape(state.schedule) : emptySchedule();
  scheduleModalTitle.textContent = mode==='onboarding'?'Horario semanal':'Editar horario';
  scheduleModalSubtitle.textContent = mode==='onboarding'
    ? 'Configura tus materias por día. Puedes editarlo después.'
    : 'Actualiza tus materias y pulsa Listo para guardar.';
  scheduleCancelBtn.style.display = mode==='edit'?'':'none';
  renderScheduleEditor();
  scheduleModal.classList.add('open');
}
function closeScheduleModal(){ scheduleModal.classList.remove('open'); editorDraft=null; }
scheduleCancelBtn.addEventListener('click', closeScheduleModal);

function renderScheduleEditor(){
  let html = '<table class="schedule-editor"><thead><tr><th>#</th>';
  DAYS.forEach(d=> html += `<th>${d}</th>`);
  html += '</tr></thead><tbody>';
  PERIODS.forEach(p=>{
    html += `<tr><td class="period">${p}</td>`;
    DAYS.forEach(d=>{
      const val = editorDraft[d][p] || '';
      const isCustom = val && !SUBJECT_OPTIONS.includes(val);
      const selectVal = isCustom ? '__custom__' : (val || '');
      const customVal = isCustom ? val : '';
      const options = [
        `<option value="">— Selecciona —</option>`,
        ...SUBJECT_OPTIONS.map(o=>`<option ${selectVal===o?'selected':''}>${o}</option>`),
        `<option value="__custom__" ${selectVal==='__custom__'?'selected':''}>Personalizado</option>`
      ].join('');
      html += `<td>
        <select data-day="${d}" data-period="${p}">${options}</select>
        <input type="text" class="custom-input ${isCustom?'show':''}"
               data-custom-day="${d}" data-custom-period="${p}"
               placeholder="Escribe materia" value="${escapeHtml(customVal)}">
      </td>`;
    });
    html += '</tr>';
    if(RECESS_AFTER.includes(p)) html += `<tr class="recess"><td colspan="${DAYS.length+1}">Recreo</td></tr>`;
  });
  html += '</tbody></table>';
  scheduleEditorWrap.innerHTML = html;

  scheduleEditorWrap.querySelectorAll('select[data-day]').forEach(sel=>{
    sel.addEventListener('change', ()=>{
      const d = sel.dataset.day, p = sel.dataset.period;
      const ci = scheduleEditorWrap.querySelector(
        `input[data-custom-day="${d}"][data-custom-period="${p}"]`);
      if(sel.value === '__custom__'){
        ci.classList.add('show'); ci.focus();
        editorDraft[d][p] = ci.value.trim();
      } else {
        ci.classList.remove('show'); ci.value='';
        editorDraft[d][p] = sel.value;
      }
    });
  });
  scheduleEditorWrap.querySelectorAll('input[data-custom-day]').forEach(inp=>{
    inp.addEventListener('input', ()=>{
      const d = inp.dataset.customDay, p = inp.dataset.customPeriod;
      editorDraft[d][p] = inp.value.trim();
    });
  });
}

scheduleSaveBtn.addEventListener('click', ()=>{
  scheduleEditorWrap.querySelectorAll('select[data-day]').forEach(sel=>{
    const d = sel.dataset.day, p = sel.dataset.period;
    if(sel.value === '__custom__'){
      const inp = scheduleEditorWrap.querySelector(
        `input[data-custom-day="${d}"][data-custom-period="${p}"]`);
      editorDraft[d][p] = inp ? inp.value.trim() : '';
    } else {
      editorDraft[d][p] = sel.value;
    }
  });
  state.schedule = ensureScheduleShape(editorDraft);
  save();
  closeScheduleModal();
  renderScheduleView();
  renderTasks();
  showToast(editorMode==='onboarding'?'Horario guardado':'Horario actualizado', '📅');
});

document.getElementById('editScheduleBtn').addEventListener('click', ()=>openScheduleEditor('edit'));
document.getElementById('clearScheduleBtn').addEventListener('click', ()=>{
  if(!state.schedule) return;
  if(confirm('¿Limpiar todo el horario semanal? Esta acción no se puede deshacer.')){
    state.schedule = null; save();
    renderScheduleView(); renderTasks();
    showToast('Horario limpiado', '🧹');
  }
});

/* ---------- Panel del formulario ---------- */
const addTaskToggle = document.getElementById('addTaskToggle');
const taskFormWrap = document.getElementById('taskFormWrap');
const cancelTaskBtn = document.getElementById('cancelTaskBtn');

function openTaskForm(){
  taskFormWrap.classList.add('open');
  addTaskToggle.textContent = 'Cerrar';
  setTimeout(()=>document.getElementById('taskTitle').focus(), 200);
}
function closeTaskForm(){
  taskFormWrap.classList.remove('open');
  addTaskToggle.textContent = 'Agregar tarea';
}
addTaskToggle.addEventListener('click', ()=>{
  if(taskFormWrap.classList.contains('open')) closeTaskForm();
  else openTaskForm();
});
cancelTaskBtn.addEventListener('click', ()=>{
  closeTaskForm();
  document.getElementById('taskForm').reset();
  document.getElementById('customSubjectLabel').style.display='none';
  document.getElementById('taskCustomSubject').value='';
});

/* ---------- Formulario nueva tarea ---------- */
const taskForm = document.getElementById('taskForm');
const subjectSelect = document.getElementById('taskSubject');
const customSubjectLabel = document.getElementById('customSubjectLabel');
const customSubjectInput = document.getElementById('taskCustomSubject');

subjectSelect.addEventListener('change', ()=>{
  if(subjectSelect.value === '__custom__'){
    customSubjectLabel.style.display = 'flex';
    customSubjectInput.focus();
  } else {
    customSubjectLabel.style.display = 'none';
    customSubjectInput.value = '';
  }
});

taskForm.addEventListener('submit', e=>{
  e.preventDefault();

  let subject = subjectSelect.value;
  if(subject === '__custom__'){
    subject = customSubjectInput.value.trim();
    if(!subject){ showToast('Escribe la materia personalizada', '⚠️'); return; }
  }
  if(!subject){ showToast('Selecciona una materia', '⚠️'); return; }

  const title = document.getElementById('taskTitle').value.trim();
  if(!title){ showToast('Falta el nombre de la tarea', '⚠️'); return; }

  const desc = document.getElementById('taskDesc').value.trim();
  if(!desc){ showToast('Añade una descripción', '⚠️'); return; }

  const dayStr = document.getElementById('taskDay').value.trim();
  const monthStr = document.getElementById('taskMonth').value.trim();
  let dueDate = null;
  if(dayStr || monthStr){
    if(!dayStr || !monthStr){
      showToast('Completa día y mes de la fecha (o déjala vacía)', '⚠️'); return;
    }
    const v = validateDate(dayStr, monthStr);
    if(!v.ok){ showToast(v.msg, '⚠️'); return; }
    dueDate = { day:v.day, month:v.month, year:27 };
  }

  state.tasks.push({
    id: uid(), title, subject, description: desc, dueDate,
    status:'todo', createdAt:Date.now(), completedAt:null
  });

  taskForm.reset();
  subjectSelect.value = '';
  customSubjectLabel.style.display = 'none';
  customSubjectInput.value = '';
  closeTaskForm();
  save();
  renderAll();
  showToast('Tarea añadida', '✅');
});

/* ---------- Confirmación de vidrio ---------- */
const glassConfirm = document.getElementById('glassConfirm');
const gcMsg = document.getElementById('gcMsg');
const gcOk = document.getElementById('gcOk');
const gcCancel = document.getElementById('gcCancel');
let pendingMove = null;

const CONFIRM_RULES = {
  'todo->doing': { msg:'¿Seguro que tu tarea está en progreso?', cancelLabel:'No está en proceso' },
  'doing->done': { msg:'¿Seguro que ya terminaste esta tarea?', cancelLabel:'No está terminada' }
};

function openGlassConfirm({ message, cancelLabel, onConfirm, onCancel }){
  if(pendingMove) closeGlassConfirm(true);
  gcMsg.textContent = message;
  gcCancel.textContent = cancelLabel || 'Cancelar';
  gcOk.textContent = 'Estoy seguro';
  glassConfirm.classList.add('show');
  glassConfirm.setAttribute('aria-hidden','false');
  pendingMove = { onConfirm, onCancel };
  setTimeout(()=>gcOk.focus(), 50);
}
function closeGlassConfirm(cancelled){
  if(!pendingMove) return;
  const pm = pendingMove;
  pendingMove = null;
  glassConfirm.classList.remove('show');
  glassConfirm.setAttribute('aria-hidden','true');
  if(cancelled && typeof pm.onCancel === 'function') pm.onCancel();
}
gcOk.addEventListener('click', ()=>{
  if(!pendingMove) return;
  const pm = pendingMove;
  pendingMove = null;
  glassConfirm.classList.remove('show');
  glassConfirm.setAttribute('aria-hidden','true');
  if(typeof pm.onConfirm === 'function') pm.onConfirm();
});
gcCancel.addEventListener('click', ()=>closeGlassConfirm(true));
document.addEventListener('keydown', e=>{
  if(e.key==='Escape' && pendingMove) closeGlassConfirm(true);
});

/* ---------- Movimiento de tareas ---------- */
function requestMove(taskId, toCol, opts = {}){
  const t = state.tasks.find(x=>x.id===taskId);
  if(!t) return;
  const fromCol = t.status;
  if(fromCol === toCol) return;
  if(pendingMove) closeGlassConfirm(true);
  const key = `${fromCol}->${toCol}`;
  const rule = CONFIRM_RULES[key];
  if(rule){
    openGlassConfirm({
      message: rule.msg,
      cancelLabel: rule.cancelLabel,
      onConfirm: ()=>applyMove(taskId, fromCol, toCol, opts),
      onCancel: ()=>{
        showToast('Movimiento cancelado', '↩️');
        requestAnimationFrame(()=>{
          const c = document.querySelector(`.card[data-id="${taskId}"]`);
          if(c) c.focus();
        });
      }
    });
  } else {
    applyMove(taskId, fromCol, toCol, opts);
  }
}
function applyMove(taskId, fromCol, toCol, opts){
  const t = state.tasks.find(x=>x.id===taskId);
  if(!t) return;
  if(t.status !== fromCol) return;
  t.status = toCol;
  if(toCol==='done' && !t.completedAt) t.completedAt = Date.now();
  if(toCol!=='done') t.completedAt = null;
  save();
  renderAll();
  if(opts.focusAfter){
    requestAnimationFrame(()=>{
      const c = document.querySelector(`.card[data-id="${taskId}"]`);
      if(c) c.focus();
    });
  }
}

/* ---------- Kanban render ---------- */
function renderTasks(){
  document.querySelectorAll('.col').forEach(c=>{
    c.querySelectorAll('.card').forEach(x=>x.remove());
  });

  const byStatus = { todo:[], doing:[], done:[] };
  state.tasks.forEach(t=>{ (byStatus[t.status]||byStatus.todo).push(t); });

  STATUSES.forEach(st=>{
    const col = document.querySelector(`.col[data-status="${st}"]`);
    if(!col) return;
    const ordered = sortTasks(byStatus[st]);
    ordered.forEach(t=>{
      const card = document.createElement('div');
      card.className='card'; card.draggable=true; card.dataset.id=t.id;
      card.tabIndex = 0;
      card.setAttribute('role','listitem');
      card.setAttribute('aria-label', `Tarea ${t.title}`);

      const idx = STATUSES.indexOf(t.status);
      const nxt = nextClassLabel(t.subject);
      const dateLabel = t.dueDate
        ? `${String(t.dueDate.day).padStart(2,'0')}/${String(t.dueDate.month).padStart(2,'0')}/${t.dueDate.year}`
        : '';
      const descHtml = t.description
        ? `<div class="desc" data-desc>${escapeHtml(t.description)}</div>
           <button type="button" class="desc-toggle" data-toggle-desc>ver más</button>`
        : '';

      card.innerHTML = `
        <div class="menu-wrap">
          <button type="button" class="menu-btn" data-menu-btn aria-label="Más opciones" aria-haspopup="true" aria-expanded="false">⋮</button>
          <div class="menu-dropdown" data-menu>
            <button type="button" data-action="edit">Editar tarea</button>
            <button type="button" class="danger-item" data-action="delete">Eliminar</button>
          </div>
        </div>
        <div class="title">${escapeHtml(t.title)}</div>
        ${descHtml}
        <div class="meta">
          <span class="tag">${escapeHtml(t.subject||'Sin materia')}</span>
          <span class="tag urgency ${nxt.cls}">${escapeHtml(nxt.text)}</span>
          ${dateLabel ? `<span class="date-tag">📅 ${escapeHtml(dateLabel)}</span>` : ''}
        </div>
        <div class="card-actions">
          <button type="button" data-move="left"  ${idx===0?'disabled':''} aria-label="Mover a columna anterior">◀</button>
          <button type="button" data-move="right" ${idx===STATUSES.length-1?'disabled':''} aria-label="Mover a columna siguiente">▶</button>
        </div>`;

      const toggle = card.querySelector('[data-toggle-desc]');
      if(toggle){
        toggle.addEventListener('click', e=>{
          e.stopPropagation();
          const d = card.querySelector('[data-desc]');
          const expanded = d.classList.toggle('expanded');
          toggle.textContent = expanded ? 'ver menos' : 'ver más';
        });
      }
      const menuBtn = card.querySelector('[data-menu-btn]');
      const menu = card.querySelector('[data-menu]');
      menuBtn.addEventListener('click', e=>{
        e.stopPropagation(); closeAllMenus();
        const open = menu.classList.toggle('open');
        menuBtn.setAttribute('aria-expanded', open?'true':'false');
      });
      menu.querySelector('[data-action="edit"]').addEventListener('click', e=>{
        e.stopPropagation(); closeAllMenus(); openEditModal(t.id);
      });
      menu.querySelector('[data-action="delete"]').addEventListener('click', e=>{
        e.stopPropagation(); closeAllMenus(); openDeleteModal(t.id);
      });
      card.addEventListener('dragstart', e=>{
        e.dataTransfer.setData('text/plain', t.id);
        e.dataTransfer.effectAllowed = 'move';
      });
      card.querySelectorAll('[data-move]').forEach(btn=>{
        btn.addEventListener('click', e=>{
          e.stopPropagation();
          const dir = btn.dataset.move==='left' ? -1 : 1;
          const next = idx + dir;
          if(next < 0 || next >= STATUSES.length) return;
          requestMove(t.id, STATUSES[next], { focusAfter:true });
        });
      });
      card.addEventListener('keydown', e=>{
        if(e.target !== card) return;
        if(e.key==='ArrowLeft'){ e.preventDefault(); const n=idx-1; if(n>=0) requestMove(t.id, STATUSES[n], { focusAfter:true }); }
        if(e.key==='ArrowRight'){ e.preventDefault(); const n=idx+1; if(n<STATUSES.length) requestMove(t.id, STATUSES[n], { focusAfter:true }); }
      });
      col.appendChild(card);
    });
  });
}

function closeAllMenus(){
  document.querySelectorAll('.menu-dropdown.open').forEach(m=>m.classList.remove('open'));
  document.querySelectorAll('.menu-btn').forEach(b=>b.setAttribute('aria-expanded','false'));
}
document.addEventListener('click', ()=>closeAllMenus());
document.addEventListener('keydown', e=>{
  if(e.key==='Escape'){
    closeAllMenus();
    closeEditModal();
    closeDeleteModal();
  }
});

document.querySelectorAll('.col').forEach(col=>{
  col.addEventListener('dragover', e=>{ e.preventDefault(); col.classList.add('drag-over'); });
  col.addEventListener('dragleave', ()=>col.classList.remove('drag-over'));
  col.addEventListener('drop', e=>{
    e.preventDefault(); col.classList.remove('drag-over');
    const id = e.dataTransfer.getData('text/plain');
    if(!id) return;
    requestMove(id, col.dataset.status, { focusAfter:true });
  });
});

/* ---------- Modal editar tarea ---------- */
const editModal = document.getElementById('editModal');
const editForm = document.getElementById('editForm');
const editSubject = document.getElementById('editSubject');
const editCustomLabel = document.getElementById('editCustomSubjectLabel');
const editCustomInput = document.getElementById('editCustomSubject');
const editCancel = document.getElementById('editCancel');
let editingId = null;

editSubject.addEventListener('change', ()=>{
  if(editSubject.value === '__custom__'){
    editCustomLabel.style.display = 'flex'; editCustomInput.focus();
  } else {
    editCustomLabel.style.display = 'none'; editCustomInput.value='';
  }
});

function openEditModal(id){
  const t = state.tasks.find(x=>x.id===id);
  if(!t) return;
  editingId = id;
  document.getElementById('editId').value = id;
  document.getElementById('editTitleInput').value = t.title || '';
  document.getElementById('editDesc').value = t.description || '';
  document.getElementById('editStatus').value = t.status || 'todo';

  if(SUBJECT_OPTIONS.includes(t.subject)){
    editSubject.value = t.subject;
    editCustomLabel.style.display='none'; editCustomInput.value='';
  } else if(t.subject){
    editSubject.value = '__custom__';
    editCustomLabel.style.display='flex'; editCustomInput.value = t.subject;
  } else {
    editSubject.value=''; editCustomLabel.style.display='none'; editCustomInput.value='';
  }

  if(t.dueDate && t.dueDate.day && t.dueDate.month){
    document.getElementById('editDay').value = String(t.dueDate.day).padStart(2,'0');
    document.getElementById('editMonth').value = String(t.dueDate.month).padStart(2,'0');
  } else {
    document.getElementById('editDay').value='';
    document.getElementById('editMonth').value='';
  }

  editModal.classList.add('open');
  document.getElementById('editTitleInput').focus();
}
function closeEditModal(){ editModal.classList.remove('open'); editingId=null; }
editCancel.addEventListener('click', closeEditModal);
editModal.addEventListener('click', e=>{ if(e.target===editModal) closeEditModal(); });

editForm.addEventListener('submit', e=>{
  e.preventDefault();
  if(!editingId) return;
  const t = state.tasks.find(x=>x.id===editingId);
  if(!t) return;

  let subject = editSubject.value;
  if(subject === '__custom__'){
    subject = editCustomInput.value.trim();
    if(!subject){ showToast('Escribe la materia personalizada', '⚠️'); return; }
  }
  if(!subject){ showToast('Selecciona una materia', '⚠️'); return; }

  const title = document.getElementById('editTitleInput').value.trim();
  if(!title){ showToast('Falta el nombre de la tarea', '⚠️'); return; }

  const dayStr = document.getElementById('editDay').value.trim();
  const monthStr = document.getElementById('editMonth').value.trim();
  let dueDate = null;
  if(dayStr || monthStr){
    if(!dayStr || !monthStr){ showToast('Completa día y mes (o deja la fecha vacía)', '⚠️'); return; }
    const v = validateDate(dayStr, monthStr);
    if(!v.ok){ showToast(v.msg, '⚠️'); return; }
    dueDate = { day:v.day, month:v.month, year:27 };
  }

  t.title = title;
  t.subject = subject;
  t.description = document.getElementById('editDesc').value.trim();
  t.dueDate = dueDate;

  const newStatus = document.getElementById('editStatus').value;
  if(newStatus !== t.status){
    t.status = newStatus;
    if(t.status==='done' && !t.completedAt) t.completedAt = Date.now();
    if(t.status!=='done') t.completedAt = null;
  }
  save();
  closeEditModal();
  renderAll();
  showToast('Tarea actualizada', '✏️');
});

/* ---------- Modal eliminar ---------- */
const deleteModal = document.getElementById('deleteModal');
const deleteCancel = document.getElementById('deleteCancel');
const deleteConfirm = document.getElementById('deleteConfirm');
let deletingId = null;
function openDeleteModal(id){ deletingId = id; deleteModal.classList.add('open'); }
function closeDeleteModal(){ deleteModal.classList.remove('open'); deletingId=null; }
deleteCancel.addEventListener('click', closeDeleteModal);
deleteModal.addEventListener('click', e=>{ if(e.target===deleteModal) closeDeleteModal(); });
deleteConfirm.addEventListener('click', ()=>{
  if(!deletingId) return;
  state.tasks = state.tasks.filter(x=>x.id!==deletingId);
  save(); closeDeleteModal(); renderAll();
  showToast('Tarea eliminada', '🗑️');
});

/* ---------- Estadísticas + doughnut ---------- */
const donutCanvas = document.getElementById('donutCanvas');
const donutPct = document.getElementById('donutPct');
const donutLbl = document.getElementById('donutLbl');
const donutLegend = document.getElementById('donutLegend');

function readColors(){
  const s = getComputedStyle(document.body);
  return {
    todo:  s.getPropertyValue('--accent').trim()  || '#7c5cff',
    doing: s.getPropertyValue('--accent2').trim() || '#22d3ee',
    done:  s.getPropertyValue('--danger').trim()  || '#ff5c7a',
    muted: s.getPropertyValue('--muted').trim()   || '#9aa0c3',
    text:  s.getPropertyValue('--text').trim()    || '#e8eaf6',
    border:s.getPropertyValue('--border').trim()  || '#262b45',
    bg:    s.getPropertyValue('--bg').trim()      || '#0f1220'
  };
}

function renderStats(){
  const todo  = state.tasks.filter(t=>t.status==='todo').length;
  const doing = state.tasks.filter(t=>t.status==='doing').length;
  const done  = state.tasks.filter(t=>t.status==='done').length;
  const total = state.tasks.length;

  document.getElementById('statTodo').textContent = todo;
  document.getElementById('statDoing').textContent = doing;
  document.getElementById('statDone').textContent = done;
  document.getElementById('statTotal').textContent = total;

  const pct = total === 0 ? 0 : Math.round((done/total)*100);
  donutPct.textContent = pct + '%';
  donutLbl.textContent = total === 0 ? 'Sin tareas' : 'Terminadas';

  const colors = readColors();
  const items = [
    { key:'todo',  name:'Pendiente',  count:todo,  color:colors.todo  },
    { key:'doing', name:'En proceso', count:doing, color:colors.doing },
    { key:'done',  name:'Terminado',  count:done,  color:colors.done  }
  ];
  donutLegend.innerHTML = items.map(it=>`
    <div class="legend-item">
      <span class="legend-dot" style="background:${it.color}"></span>
      <span class="name">${it.name}</span>
      <span class="count">${it.count}</span>
    </div>
  `).join('') + (total===0
    ? `<div class="donut-empty">Aún no hay tareas. Añade una para ver tu progreso.</div>` : '');

  drawDonut({ todo, doing, done, total }, colors);
}

function drawDonut(counts, colors){
  const c = donutCanvas;
  const dpr = window.devicePixelRatio || 1;
  const size = 180;
  c.width = size*dpr; c.height = size*dpr;
  c.style.width = size+'px'; c.style.height = size+'px';
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,size,size);

  const cx = size/2, cy = size/2, radius = 66, lineWidth = 22;
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI*2);
  ctx.strokeStyle = colors.border; ctx.lineWidth = lineWidth; ctx.stroke();

  const total = counts.total;
  if(total === 0) return;

  const segments = [
    { value: counts.todo,  color: colors.todo  },
    { value: counts.doing, color: colors.doing },
    { value: counts.done,  color: colors.done  }
  ].filter(s=>s.value>0);

  let start = -Math.PI/2; const gap = 0.02;
  segments.forEach(seg=>{
    const angle = (seg.value/total)*Math.PI*2;
    const end = start + angle;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start+gap/2, end-gap/2);
    ctx.strokeStyle = seg.color; ctx.lineWidth = lineWidth; ctx.lineCap='butt';
    ctx.stroke();
    start = end;
  });

  ctx.beginPath(); ctx.arc(cx, cy, radius-lineWidth/2-2, 0, Math.PI*2);
  ctx.strokeStyle='rgba(255,255,255,0.04)'; ctx.lineWidth=1; ctx.stroke();
}

/* ---------- Tema ---------- */
document.getElementById('themeBtn').onclick = ()=>{
  state.settings.theme = state.settings.theme==='dark'?'light':'dark';
  applyTheme(); save(); renderStats();
};
function applyTheme(){
  document.documentElement.setAttribute('data-theme',
    state.settings.theme==='dark'?'dark':'light');
  document.getElementById('themeBtn').textContent =
    state.settings.theme==='dark'?'🌙 Tema':'☀️ Tema';
}

/* ---------- Splash / bienvenida ---------- */
const splash = document.getElementById('splash');
let splashFinished = false;

function finishSplash(){
  if(splashFinished) return;
  splashFinished = true;
  document.body.classList.remove('splash-active');
  if(splash){
    splash.classList.add('leaving');
    setTimeout(()=>{ if(splash && splash.parentNode) splash.parentNode.removeChild(splash); }, 520);
  }
  if(!state.schedule){
    openScheduleEditor('onboarding');
  }
}

function initSplash(){
  if(!splash){
    if(!state.schedule) openScheduleEditor('onboarding');
    return;
  }
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(reduce){
    requestAnimationFrame(finishSplash);
    return;
  }
  const autoTimer = setTimeout(finishSplash, 2150);
  const skip = ()=>{ clearTimeout(autoTimer); finishSplash(); };
  splash.addEventListener('click', skip, { once:true });
  document.addEventListener('keydown', function onKey(e){
    if(e.key === 'Escape'){ document.removeEventListener('keydown', onKey); skip(); }
  });
}

/* ---------- Init ---------- */
function renderAll(){
  applyTheme();
  renderScheduleView();
  renderTasks();
  renderStats();
}
renderAll();
window.addEventListener('resize', ()=>renderStats());

initSplash();
