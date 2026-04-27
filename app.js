import { initializeApp } from "https://www.gstatic.com/firebasejs/10.11.0/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.11.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, getDocs, setDoc, getDoc, query, where, deleteField
} from "https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyB-opUykbG0p5PRfasdf3QK8V7Bk1z0uec",
  authDomain: "internship-tracker-d9bf6.firebaseapp.com",
  projectId: "internship-tracker-d9bf6",
  storageBucket: "internship-tracker-d9bf6.firebasestorage.app",
  messagingSenderId: "853116874837",
  appId: "1:853116874837:web:8b222a017b7c339aa0a4dc",
  measurementId: "G-GMWJ55MWTM"
};

const app = initializeApp(firebaseConfig);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const auth = getAuth(app);

// ─── CLOCK PICKER (with auto-advance flow) ───
const FLOW_FIELDS = [
  { id: 'amIn', label: 'Morning In' },
  { id: 'amOut', label: 'Morning Out' },
  { id: 'pmIn', label: 'Afternoon In' },
  { id: 'pmOut', label: 'Afternoon Out' }
];

const ClockPicker = (() => {
  let overlay, hourBtn, minBtn, amBtn, pmBtn, face, hand, flowLabel, stepsContainer, actionsDiv;
  let mode = 'hour', selectedHour = 12, selectedMin = 0, isPM = false;
  let targetInput = null, isDragging = false;
  // Flow state
  let flowActive = false, flowIndex = 0;
  let flowResults = {}; // { amIn: '08:00', amOut: '12:00', ... }
  let activeFields = [];

  function init() {
    overlay = document.createElement('div');
    overlay.className = 'clock-overlay';
    overlay.innerHTML = `
      <div class="clock-modal">
        <div class="clock-date-indicator" id="cpDate" style="display:none"></div>
        <div class="clock-duty-toggle" id="cpDutyToggle" style="display:none">
          <button type="button" class="cp-duty-btn active" data-mode="full">Full Day</button>
          <button type="button" class="cp-duty-btn" data-mode="am">Morning Only</button>
          <button type="button" class="cp-duty-btn" data-mode="pm">Afternoon Only</button>
        </div>
        <div class="clock-flow-label" id="cpFlowLabel" style="display:none"></div>
        <div class="clock-flow-steps" id="cpFlowSteps" style="display:none"></div>
        <div class="clock-header">
          <button type="button" class="clock-time-btn active" id="cpHourBtn">12</button>
          <span class="clock-separator">:</span>
          <button type="button" class="clock-time-btn" id="cpMinBtn">00</button>
          <div class="ampm-toggle">
            <button type="button" class="ampm-btn" id="cpAM">AM</button>
            <button type="button" class="ampm-btn active" id="cpPM">PM</button>
          </div>
        </div>
        <div class="clock-face-container">
          <div class="clock-face" id="cpFace">
            <div class="clock-hand" id="cpHand"></div>
            <div class="clock-center"></div>
          </div>
          <div class="minute-grid" id="cpMinGrid" style="display:none"></div>
        </div>
        <div class="clock-actions" id="cpActions">
          <button type="button" class="btn-back-clock" id="cpBack" style="display:none">← Back</button>
          <button type="button" class="btn-cancel-clock" id="cpCancel">Cancel</button>
          <button type="button" class="btn-ok-clock" id="cpNext" style="display:none">Next →</button>
          <button type="button" class="btn-ok-clock" id="cpOk" style="display:none">OK</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    hourBtn = document.getElementById('cpHourBtn');
    minBtn = document.getElementById('cpMinBtn');
    amBtn = document.getElementById('cpAM');
    pmBtn = document.getElementById('cpPM');
    face = document.getElementById('cpFace');
    hand = document.getElementById('cpHand');
    flowLabel = document.getElementById('cpFlowLabel');
    stepsContainer = document.getElementById('cpFlowSteps');
    actionsDiv = document.getElementById('cpActions');
    hourBtn.addEventListener('click', () => { if (mode === 'hour') enableTyping('hour'); else setMode('hour'); });
    minBtn.addEventListener('click', () => { if (mode === 'minute') enableTyping('minute'); else setMode('minute'); });
    amBtn.addEventListener('click', () => { isPM = false; amBtn.classList.add('active'); pmBtn.classList.remove('active'); });
    pmBtn.addEventListener('click', () => { isPM = true; pmBtn.classList.add('active'); amBtn.classList.remove('active'); });
    document.getElementById('cpBack').addEventListener('click', goBack);
    document.getElementById('cpCancel').addEventListener('click', cancelFlow);
    document.getElementById('cpNext').addEventListener('click', onNextClicked);
    document.getElementById('cpOk').addEventListener('click', confirmSingle);
    document.querySelectorAll('.cp-duty-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        if (!flowActive) return;
        document.querySelectorAll('.cp-duty-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        const mode = e.target.dataset.mode;
        if (mode === 'am') activeFields = [FLOW_FIELDS[0], FLOW_FIELDS[1]];
        else if (mode === 'pm') activeFields = [FLOW_FIELDS[2], FLOW_FIELDS[3]];
        else activeFields = [...FLOW_FIELDS];
        flowIndex = 0;
        overlay.classList.remove('active');
        setTimeout(() => openFlowStep(), 250);
      });
    });
    face.addEventListener('pointerdown', onDown);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);

    // Build verification modal
    buildVerifyModal();
  }

  // Start the full flow from a given field
  function startFlow(startIdx) {
    flowActive = true;
    activeFields = [...FLOW_FIELDS];
    document.querySelectorAll('.cp-duty-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'full'));

    const dStr = document.getElementById('dateInput').value;
    if (dStr) {
      const d = new Date(dStr + 'T00:00:00');
      const m = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      document.getElementById('cpDate').textContent = `${m[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    }
    document.getElementById('cpDate').style.display = '';
    document.getElementById('cpDutyToggle').style.display = '';

    flowIndex = startIdx || 0;
    flowResults = {};
    // Pre-fill any existing values
    FLOW_FIELDS.forEach(f => {
      const el = document.getElementById(f.id);
      flowResults[f.id] = el.dataset.timeValue || '';
    });
    openFlowStep();
  }

  // Open a single field (no flow)
  function openSingle(el) {
    flowActive = false;
    const dStr = document.getElementById('dateInput').value;
    if (dStr) {
      const d = new Date(dStr + 'T00:00:00');
      const m = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      document.getElementById('cpDate').textContent = `${m[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    }
    document.getElementById('cpDate').style.display = '';
    document.getElementById('cpDutyToggle').style.display = 'none';

    targetInput = el;
    const val = el.dataset.timeValue || '';
    if (val) { const [h, m] = val.split(':').map(Number); selectedHour = h % 12 || 12; selectedMin = m; isPM = h >= 12; }
    else { selectedHour = 12; selectedMin = 0; isPM = false; }
    // Hide flow UI, show OK, hide back
    flowLabel.style.display = 'none';
    stepsContainer.style.display = 'none';
    document.getElementById('cpOk').style.display = '';
    document.getElementById('cpNext').style.display = 'none';
    document.getElementById('cpBack').style.display = 'none';
    updateDisp(); setMode('hour'); syncAmPm();
    overlay.classList.add('active');
  }

  function openFlowStep() {
    const field = activeFields[flowIndex];
    targetInput = document.getElementById(field.id);
    // Load existing value if any
    const val = flowResults[field.id] || '';
    if (val) { const [h, m] = val.split(':').map(Number); selectedHour = h % 12 || 12; selectedMin = m; isPM = h >= 12; }
    else {
      // Smart defaults based on field
      if (field.id === 'amIn') { selectedHour = 8; selectedMin = 0; isPM = false; }
      else if (field.id === 'amOut') { selectedHour = 12; selectedMin = 0; isPM = true; }
      else if (field.id === 'pmIn') { selectedHour = 1; selectedMin = 0; isPM = true; }
      else { selectedHour = 5; selectedMin = 0; isPM = true; }
    }
    // Show flow UI, hide OK, show/hide back
    flowLabel.style.display = '';
    flowLabel.textContent = field.label;
    stepsContainer.style.display = '';
    document.getElementById('cpOk').style.display = 'none';
    document.getElementById('cpNext').style.display = '';
    document.getElementById('cpBack').style.display = flowIndex > 0 ? '' : 'none';
    renderSteps();
    updateDisp(); setMode('hour'); syncAmPm();
    overlay.classList.add('active');
  }

  function renderSteps() {
    stepsContainer.innerHTML = '';
    activeFields.forEach((f, i) => {
      const dot = document.createElement('div');
      dot.className = 'clock-flow-step';
      if (i < flowIndex) dot.classList.add('done');
      if (i === flowIndex) dot.classList.add('active');
      stepsContainer.appendChild(dot);
    });
  }

  function syncAmPm() {
    isPM ? (pmBtn.classList.add('active'), amBtn.classList.remove('active')) : (amBtn.classList.add('active'), pmBtn.classList.remove('active'));
  }

  function cancelFlow() {
    overlay.classList.remove('active');
    flowActive = false;
    targetInput = null;
  }

  function goBack() {
    if (!flowActive || flowIndex <= 0) return;
    flowIndex--;
    overlay.classList.remove('active');
    setTimeout(() => openFlowStep(), 250);
  }

  function confirmSingle() {
    if (!targetInput) return;
    applyTimeToField(targetInput);
    overlay.classList.remove('active');
    targetInput = null;
  }

  function onNextClicked() {
    if (!flowActive) return;
    let h = selectedHour % 12; if (isPM) h += 12;
    const timeStr = `${String(h).padStart(2, '0')}:${String(selectedMin).padStart(2, '0')}`;
    flowResults[activeFields[flowIndex].id] = timeStr;
    applyTimeToField(targetInput);

    flowIndex++;
    if (flowIndex < activeFields.length) {
      overlay.classList.remove('active');
      setTimeout(() => openFlowStep(), 350);
    } else {
      overlay.classList.remove('active');
      flowActive = false;
      setTimeout(() => showVerification(), 350);
    }
  }

  function applyTimeToField(el) {
    let h = selectedHour % 12; if (isPM) h += 12;
    const timeStr = `${String(h).padStart(2, '0')}:${String(selectedMin).padStart(2, '0')}`;
    el.dataset.timeValue = timeStr;
    el.querySelector('.time-text').textContent = `${selectedHour}:${String(selectedMin).padStart(2, '0')} ${isPM ? 'PM' : 'AM'}`;
    el.classList.remove('empty'); el.classList.add('has-value');
    return timeStr;
  }

  function onMinuteComplete() {
    if (!flowActive) return; // Single mode — user must click OK
    // Save result and advance
    let h = selectedHour % 12; if (isPM) h += 12;
    const timeStr = `${String(h).padStart(2, '0')}:${String(selectedMin).padStart(2, '0')}`;
    flowResults[activeFields[flowIndex].id] = timeStr;
    applyTimeToField(targetInput);

    flowIndex++;
    if (flowIndex < activeFields.length) {
      // Brief pause then open next
      overlay.classList.remove('active');
      setTimeout(() => openFlowStep(), 350);
    } else {
      // Flow complete — show verification
      overlay.classList.remove('active');
      flowActive = false;
      setTimeout(() => showVerification(), 350);
    }
  }

  // ─── Verification Modal ───
  let verifyOverlay;
  function buildVerifyModal() {
    verifyOverlay = document.createElement('div');
    verifyOverlay.className = 'verify-overlay';
    verifyOverlay.innerHTML = `
      <div class="verify-modal">
        <div class="verify-title">Confirm Your Hours</div>
        <div class="verify-grid" id="verifyGrid"></div>
        <div class="verify-total" id="verifyTotal"></div>
        <div class="verify-actions">
          <button type="button" class="verify-btn-back" id="verifyBack">← Re-enter</button>
          <button type="button" class="verify-btn-confirm" id="verifyConfirm">✓ Confirm & Log</button>
        </div>
      </div>`;
    document.body.appendChild(verifyOverlay);
    document.getElementById('verifyBack').addEventListener('click', () => {
      verifyOverlay.classList.remove('active');
      // Restart flow from beginning
      startFlow(0);
    });
    document.getElementById('verifyConfirm').addEventListener('click', () => {
      verifyOverlay.classList.remove('active');
      // Submit the form programmatically
      document.getElementById('timeForm').dispatchEvent(new Event('submit', { cancelable: true }));
    });
    verifyOverlay.addEventListener('click', e => { if (e.target === verifyOverlay) verifyOverlay.classList.remove('active'); });
  }

  function showVerification() {
    const grid = document.getElementById('verifyGrid');
    grid.innerHTML = '';
    let totalH = 0;
    FLOW_FIELDS.forEach(f => {
      const val = flowResults[f.id];
      const el = document.getElementById(f.id);
      const displayText = val ? el.querySelector('.time-text').textContent : '—';
      grid.innerHTML += `
        <div class="verify-item">
          <div class="verify-item-label">${f.label}</div>
          <div class="verify-item-value ${val ? '' : 'empty-val'}">${displayText}</div>
        </div>`;
    });
    const date = document.getElementById('dateInput').value;
    const duty = calculateDutyHours(date, flowResults.amIn || '', flowResults.amOut || '', flowResults.pmIn || '', flowResults.pmOut || '');
    totalH = duty.totalH;
    document.getElementById('verifyTotal').innerHTML = `
      <div class="verify-total-label">Estimated Total</div>
      <div class="verify-total-value">${totalH.toFixed(2)} hrs</div>`;
    verifyOverlay.classList.add('active');
  }

  // ─── Clock face logic ───
  let _minGrid;
  function getMinGrid() { if (!_minGrid) _minGrid = document.getElementById('cpMinGrid'); return _minGrid; }

  function setMode(m) {
    mode = m;
    hourBtn.classList.toggle('active', m === 'hour');
    minBtn.classList.toggle('active', m === 'minute');
    if (m === 'hour') {
      face.style.display = ''; getMinGrid().style.display = 'none';
      renderFace(); updateHand();
    } else {
      face.style.display = 'none'; getMinGrid().style.display = '';
      renderMinuteGrid();
    }
  }

  function renderFace() {
    face.querySelectorAll('.clock-number').forEach(n => n.remove());
    for (let i = 1; i <= 12; i++) {
      const n = mkNum(i, i, 12);
      if (i === selectedHour) n.classList.add('selected');
      face.appendChild(n);
    }
  }

  function renderMinuteGrid() {
    getMinGrid().innerHTML = '';
    for (let v = 0; v < 60; v++) {
      const el = document.createElement('div');
      el.className = 'mg-cell';
      el.textContent = String(v).padStart(2, '0');
      if (v % 5 === 0) el.classList.add('major');
      if (v === selectedMin) el.classList.add('selected');
      el.addEventListener('click', () => {
        selectedMin = v; updateDisp(); renderMinuteGrid();
        setTimeout(() => onMinuteComplete(), 350);
      });
      getMinGrid().appendChild(el);
    }
  }

  function mkNum(label, idx, total) {
    const el = document.createElement('div'); el.className = 'clock-number'; el.textContent = label;
    const ang = (idx * 360 / total) - 90, rad = ang * Math.PI / 180, r = 88, cx = 110 - 16, cy = 110 - 16;
    el.style.left = (cx + r * Math.cos(rad)) + 'px'; el.style.top = (cy + r * Math.sin(rad)) + 'px';
    el.addEventListener('click', () => {
      selectedHour = parseInt(label) || 12; updateDisp(); renderFace(); updateHand();
      setTimeout(() => setMode('minute'), 300);
    });
    return el;
  }

  function enableTyping(which) {
    const btn = which === 'hour' ? hourBtn : minBtn;
    const cur = which === 'hour' ? selectedHour : selectedMin;
    const input = document.createElement('input');
    input.type = 'number'; input.className = 'clock-inline-input';
    input.value = cur; input.min = which === 'hour' ? 1 : 0;
    input.max = which === 'hour' ? 12 : 59;
    btn.textContent = ''; btn.appendChild(input);
    input.focus(); input.select();
    const commit = () => {
      let val = parseInt(input.value) || 0;
      if (which === 'hour') { val = Math.max(1, Math.min(12, val)); selectedHour = val; }
      else { val = Math.max(0, Math.min(59, val)); selectedMin = val; }
      updateDisp();
      if (which === 'hour') { renderFace(); updateHand(); }
      else { renderMinuteGrid(); }
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); } });
  }

  function updateDisp() { hourBtn.textContent = String(selectedHour).padStart(2, '0'); minBtn.textContent = String(selectedMin).padStart(2, '0'); }
  function updateHand() { hand.style.transform = `translateX(-50%) rotate(${(selectedHour % 12) * 30}deg)`; }
  function getAng(e) { const r = face.getBoundingClientRect(); let a = Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI + 90; return a < 0 ? a + 360 : a; }
  function pick(a) { let h = Math.round(a / 30); selectedHour = h === 0 || h > 12 ? 12 : h; updateDisp(); renderFace(); updateHand(); }
  function onDown(e) { if (mode !== 'hour') return; isDragging = true; face.setPointerCapture(e.pointerId); pick(getAng(e)); }
  function onMove(e) { if (isDragging) pick(getAng(e)); }
  function onUp() { if (isDragging) { isDragging = false; setTimeout(() => setMode('minute'), 250); } }

  return { init, startFlow, openSingle };
})();

// ─── DATE PICKER ───
const DatePicker = (() => {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  let overlay, title, grid, viewYear, viewMonth, pickedDate;

  function init() {
    overlay = document.createElement('div');
    overlay.className = 'datepicker-overlay';
    overlay.innerHTML = `
      <div class="datepicker-modal">
        <div class="dp-header">
          <span class="dp-title" id="dpTitle"></span>
          <div class="dp-nav">
            <button type="button" class="dp-nav-btn" id="dpPrev">‹</button>
            <button type="button" class="dp-nav-btn" id="dpNext">›</button>
          </div>
        </div>
        <div class="dp-weekdays">${DAYS.map(d => `<div class="dp-wd">${d}</div>`).join('')}</div>
        <div class="dp-days" id="dpDays"></div>
        <div class="dp-footer">
          <button type="button" class="dp-btn-today" id="dpToday">Today</button>
          <button type="button" class="dp-btn-cancel" id="dpCancel">Cancel</button>
          <button type="button" class="dp-btn-ok" id="dpOk">OK</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    title = document.getElementById('dpTitle');
    grid = document.getElementById('dpDays');
    document.getElementById('dpPrev').addEventListener('click', () => { viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } render(); });
    document.getElementById('dpNext').addEventListener('click', () => { viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } render(); });
    document.getElementById('dpToday').addEventListener('click', () => { const t = new Date(); pickedDate = fmtDate(t); viewYear = t.getFullYear(); viewMonth = t.getMonth(); render(); });
    document.getElementById('dpCancel').addEventListener('click', close);
    document.getElementById('dpOk').addEventListener('click', confirm);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  }

  function open() {
    const cur = document.getElementById('dateInput').value;
    if (cur) {
      const d = new Date(cur + 'T00:00:00');
      viewYear = d.getFullYear(); viewMonth = d.getMonth(); pickedDate = cur;
    } else {
      const t = new Date(); viewYear = t.getFullYear(); viewMonth = t.getMonth(); pickedDate = fmtDate(t);
    }
    render();
    overlay.classList.add('active');
  }

  function close() { overlay.classList.remove('active'); }

  function confirm() {
    if (!pickedDate) return;
    setDate(pickedDate);
    close();
  }

  function setDate(dateStr) {
    document.getElementById('dateInput').value = dateStr;
    const d = new Date(dateStr + 'T00:00:00');
    const display = document.getElementById('dateDisplay');
    display.querySelector('.date-text').textContent = `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    display.classList.remove('empty');
    display.classList.add('has-value');
  }

  function render() {
    title.textContent = `${MONTHS[viewMonth]} ${viewYear}`;
    grid.innerHTML = '';
    const first = new Date(viewYear, viewMonth, 1).getDay();
    const days = new Date(viewYear, viewMonth + 1, 0).getDate();
    const todayStr = fmtDate(new Date());
    // Prev month
    const prevDays = new Date(viewYear, viewMonth, 0).getDate();
    for (let i = first - 1; i >= 0; i--) {
      const el = document.createElement('div'); el.className = 'dp-day other';
      el.textContent = prevDays - i; grid.appendChild(el);
    }
    // Current month
    for (let day = 1; day <= days; day++) {
      const ds = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const el = document.createElement('div'); el.className = 'dp-day';
      el.textContent = day;
      if (ds === todayStr) el.classList.add('today');
      if (ds === pickedDate) el.classList.add('selected');
      el.addEventListener('click', () => { pickedDate = ds; render(); });
      grid.appendChild(el);
    }
    // Next month
    const total = first + days; const rem = total % 7 === 0 ? 0 : 7 - (total % 7);
    for (let i = 1; i <= rem; i++) {
      const el = document.createElement('div'); el.className = 'dp-day other';
      el.textContent = i; grid.appendChild(el);
    }
  }

  return { init, open, setDate };
})();

// ─── CUSTOM CONFIRM ───
function showConfirm(title, msg, onOk) {
  let ov = document.querySelector('.confirm-overlay');
  if (!ov) {
    ov = document.createElement('div'); ov.className = 'confirm-overlay';
    ov.innerHTML = `<div class="confirm-dialog"><h3></h3><p></p><div class="confirm-actions"><button class="btn-confirm-cancel">Cancel</button><button class="btn-confirm-ok">Delete</button></div></div>`;
    document.body.appendChild(ov);
  }
  ov.querySelector('h3').textContent = title;
  ov.querySelector('p').textContent = msg;
  ov.classList.add('active');
  const cancel = ov.querySelector('.btn-confirm-cancel');
  const ok = ov.querySelector('.btn-confirm-ok');
  const cleanup = () => { ov.classList.remove('active'); cancel.replaceWith(cancel.cloneNode(true)); ok.replaceWith(ok.cloneNode(true)); };
  ov.querySelector('.btn-confirm-cancel').addEventListener('click', cleanup);
  ov.querySelector('.btn-confirm-ok').addEventListener('click', () => { cleanup(); onOk(); });
}

// ─── TOAST ───
function showToast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2500);
}

// ─── SVG ICONS ───
const ICONS = {
  info: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
  cal: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  trash: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  edit: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  reset: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><polyline points="1 4 1 10 7 10"/><polyline points="23 20 23 14 17 14"/><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"/></svg>`,
  smTrash: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  clock: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  pin: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
  file: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
  smCal: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  plus: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  close: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
};

// ─── APP STATE ───
let logs = [];
let userTasks = [];
let calYear, calMonth, selectedDate = null;
let editingLogId = null;
let currentUser = null;
let currentUserProfile = null;
let unsubscribeLogs = null;
let unsubscribeTasks = null;
let unsubscribeProfile = null;
let firebaseInitialized = false;

document.addEventListener('DOMContentLoaded', () => {
  // --- THEME TOGGLE ---
  const savedTheme = localStorage.getItem('internshipTheme');
  const themeToggle = document.getElementById('themeToggle');
  if (savedTheme === 'light') {
    document.body.classList.add('light-theme');
    themeToggle.textContent = '🌙';
  }
  themeToggle.addEventListener('click', () => {
    document.body.classList.toggle('light-theme');
    const isLight = document.body.classList.contains('light-theme');
    themeToggle.textContent = isLight ? '🌙' : '☀️';
    localStorage.setItem('internshipTheme', isLight ? 'light' : 'dark');
  });

  // --- AUTH UI TOGGLES ---
  const authLayout = document.getElementById('authLayout');
  const appLayout = document.getElementById('appLayout');
  document.getElementById('showRegister').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('registerForm').style.display = 'block';
  });
  document.getElementById('showLogin').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('registerForm').style.display = 'none';
    document.getElementById('loginForm').style.display = 'block';
  });

  // --- AUTH STATE LISTENER ---
  onAuthStateChanged(auth, async (user) => {
    if (user) {
      currentUser = user;
      authLayout.style.display = 'none';
      appLayout.style.display = ''; // Restore original display mode (grid)

      // Data Adoption Logic for specific user
      if (user.email && user.email.toLowerCase() === 'kennetharnelprestoza@gmail.com') {
        try {
          const q = query(collection(db, "logs"));
          const snap = await getDocs(q);
          let adoptedCount = 0;
          const promises = [];
          snap.forEach(d => {
            if (!d.data().userId) {
              promises.push(updateDoc(d.ref, { userId: user.uid }));
              adoptedCount++;
            }
          });
          await Promise.all(promises);
          if (adoptedCount > 0) {
            showToast(`Successfully adopted ${adoptedCount} previous logs!`);
          }
        } catch (err) {
          showToast('Adoption Error: ' + err.message);
          console.error(err);
        }
      }

      // Profile Listener
      if (unsubscribeProfile) unsubscribeProfile();
      unsubscribeProfile = onSnapshot(doc(db, "users", user.uid), (docSnap) => {
        if (docSnap.exists()) {
          currentUserProfile = docSnap.data();
          // Update Profile Header UI
          document.getElementById('headerFullName').textContent = currentUserProfile.fullName || 'User Profile';
          document.getElementById('headerSchool').textContent = currentUserProfile.school || 'Click to set up';
          if (currentUserProfile.avatar) {
            document.getElementById('headerAvatar').src = currentUserProfile.avatar;
            document.getElementById('headerAvatar').style.display = 'block';
            document.getElementById('headerAvatarPlaceholder').style.display = 'none';
          }
        } else {
          currentUserProfile = null;
        }
      });

      // Migrate any existing local storage directly to this user's account
      const localLogsStr = localStorage.getItem('internshipLogs');
      if (localLogsStr) {
        try {
          const localLogs = JSON.parse(localLogsStr);
          if (localLogs && localLogs.length > 0) {
            showToast('Migrating old data to your account...');
            for (const log of localLogs) {
              log.userId = user.uid; // Assign to current user
              await addDoc(collection(db, "logs"), log);
            }
            localStorage.removeItem('internshipLogs'); // Clear once migrated
          }
        } catch (err) {
          console.error("Migration error:", err);
        }
      }

      // Subscribe to User's Logs
      if (unsubscribeLogs) unsubscribeLogs();

      let qLogs;
      // For your specific account, we remove the filter temporarily so the app can "see" the orphaned local cache logs
      if (user.email && user.email.toLowerCase() === 'kennetharnelprestoza@gmail.com') {
        qLogs = query(collection(db, "logs"));
      } else {
        qLogs = query(collection(db, "logs"), where("userId", "==", user.uid));
      }

      unsubscribeLogs = onSnapshot(qLogs, (snapshot) => {
        logs = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          logs.push({ firestoreId: docSnap.id, ...data });
          if (!data.userId) {
            updateDoc(docSnap.ref, { userId: user.uid }).catch(e => console.error("Update failed", e));
          }
          // Migrate embedded tasks to separate collection
          if (data.tasks && data.tasks.length > 0) {
            data.tasks.forEach(t => {
              addDoc(collection(db, "tasks"), {
                userId: user.uid, date: data.date,
                text: t.text || '', completed: !!t.completed,
                type: t.type || 'task', isAllDay: t.isAllDay !== false,
                startTime: t.startTime || '', endTime: t.endTime || '',
                endDate: t.endDate || null, priority: t.priority || 'None',
                location: t.location || '', url: t.url || '',
                notes: t.notes || '', createdAt: Date.now()
              }).catch(console.error);
            });
            updateDoc(docSnap.ref, { tasks: deleteField() }).catch(console.error);
          }
        });
        logs.sort((a, b) => new Date(b.date) - new Date(a.date));
        if (typeof renderCalendar === 'function') { renderCalendar(); renderDetail(); renderStats(); }
      }, (error) => {
        showToast("Database Error: Check your Firebase Rules!");
        console.error(error);
      });

      // Tasks Listener (separate collection)
      if (unsubscribeTasks) unsubscribeTasks();
      const qTasks = query(collection(db, "tasks"), where("userId", "==", user.uid));
      unsubscribeTasks = onSnapshot(qTasks, (snapshot) => {
        userTasks = [];
        snapshot.forEach(d => userTasks.push({ id: d.id, ...d.data() }));
        userTasks.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        if (typeof renderCalendar === 'function') { renderCalendar(); }
        if (typeof renderTasks === 'function') { renderTasks(); }
      });
    } else {
      currentUser = null;
      currentUserProfile = null;
      if (unsubscribeLogs) unsubscribeLogs();
      if (unsubscribeTasks) unsubscribeTasks();
      if (unsubscribeProfile) unsubscribeProfile();
      authLayout.style.display = 'flex';
      appLayout.style.display = 'none';
    }
  });

  // --- LOGIN HANDLER ---
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.textContent = 'Signing In...';
    try {
      await signInWithEmailAndPassword(auth, document.getElementById('loginEmail').value, document.getElementById('loginPassword').value);
    } catch (error) {
      showToast('Error: ' + error.message);
    } finally {
      btn.textContent = 'Sign In';
    }
  });

  // --- REGISTER HANDLER ---
  document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.textContent = 'Registering...';
    try {
      const email = document.getElementById('regEmail').value;
      const pass = document.getElementById('regPassword').value;
      const cred = await createUserWithEmailAndPassword(auth, email, pass);

      // Save User Profile
      await setDoc(doc(db, "users", cred.user.uid), {
        fullName: document.getElementById('regFullName').value,
        school: document.getElementById('regSchool').value,
        internshipPlace: document.getElementById('regPlace').value,
        hoursNeeded: parseInt(document.getElementById('regHours').value) || 0,
        email: email
      });
    } catch (error) {
      showToast('Error: ' + error.message);
    } finally {
      btn.textContent = 'Register';
    }
  });

  // --- PROFILE LOGIC ---
  const profileOverlay = document.getElementById('profileOverlay');

  const openProfileModal = () => {
    if (!currentUser) return;
    const d = currentUserProfile || {};
    document.getElementById('profFullName').value = d.fullName || '';
    document.getElementById('profSchool').value = d.school || '';
    document.getElementById('profPlace').value = d.internshipPlace || '';
    document.getElementById('profHours').value = d.hoursNeeded || '';
    document.getElementById('profEarliestAmIn').value = d.earliestAmIn || '';
    document.getElementById('profLatestAmOut').value = d.latestAmOut || '';
    document.getElementById('profEarliestPmIn').value = d.earliestPmIn || '';

    if (d.avatar) {
      document.getElementById('modalAvatar').src = d.avatar;
      document.getElementById('modalAvatar').style.display = 'block';
      document.getElementById('modalAvatarPlaceholder').style.display = 'none';
      document.getElementById('profAvatarBase64').value = d.avatar;
    } else {
      document.getElementById('modalAvatar').style.display = 'none';
      document.getElementById('modalAvatarPlaceholder').style.display = 'block';
      document.getElementById('profAvatarBase64').value = '';
    }
    profileOverlay.style.display = 'flex';
  };

  document.getElementById('btnProfileHeader').addEventListener('click', openProfileModal);

  // Avatar Upload Logic
  document.getElementById('btnUploadAvatar').addEventListener('click', () => {
    document.getElementById('profAvatarInput').click();
  });

  document.getElementById('profAvatarInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        // Max dimension 150x150
        const MAX_SIZE = 150;
        let width = img.width; let height = img.height;
        if (width > height) {
          if (width > MAX_SIZE) { height *= MAX_SIZE / width; width = MAX_SIZE; }
        } else {
          if (height > MAX_SIZE) { width *= MAX_SIZE / height; height = MAX_SIZE; }
        }
        canvas.width = width; canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/webp', 0.8);

        document.getElementById('modalAvatar').src = dataUrl;
        document.getElementById('modalAvatar').style.display = 'block';
        document.getElementById('modalAvatarPlaceholder').style.display = 'none';
        document.getElementById('profAvatarBase64').value = dataUrl;
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('btnCancelProfile').addEventListener('click', () => profileOverlay.style.display = 'none');
  document.getElementById('profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!currentUser) return;
    const btn = e.target.querySelector('button[type="submit"]');
    btn.textContent = 'Saving...';

    const payload = {
      fullName: document.getElementById('profFullName').value,
      school: document.getElementById('profSchool').value,
      internshipPlace: document.getElementById('profPlace').value,
      hoursNeeded: parseInt(document.getElementById('profHours').value) || 0,
      earliestAmIn: document.getElementById('profEarliestAmIn').value || '',
      latestAmOut: document.getElementById('profLatestAmOut').value || '',
      earliestPmIn: document.getElementById('profEarliestPmIn').value || '',
      avatar: document.getElementById('profAvatarBase64').value || '',
      email: currentUser.email
    };

    // Fire and forget (Offline-first approach)
    setDoc(doc(db, "users", currentUser.uid), payload, { merge: true })
      .catch(error => {
        console.error(error);
        showToast('Background sync error: ' + error.message);
      });

    // Close modal immediately for snappy UI
    setTimeout(() => {
      showToast('Profile updated!');
      profileOverlay.style.display = 'none';
      btn.textContent = 'Save Changes';
    }, 300);
  });

  // --- SIGN OUT ---
  document.getElementById('btnSignOut').addEventListener('click', () => {
    signOut(auth);
  });

  ClockPicker.init();
  DatePicker.init();
  const today = new Date();
  calYear = today.getFullYear(); calMonth = today.getMonth();
  selectedDate = fmtDate(today);
  // Set today's date via custom picker
  DatePicker.setDate(selectedDate);

  // Wire date display click
  document.getElementById('dateDisplay').addEventListener('click', () => DatePicker.open());

  // Wire time display clicks — start flow from clicked field
  document.querySelectorAll('.time-display').forEach(el => {
    el.addEventListener('click', () => {
      const idx = FLOW_FIELDS.findIndex(f => f.id === el.id);
      ClockPicker.startFlow(idx >= 0 ? idx : 0);
    });
  });

  document.getElementById('calPrev').addEventListener('click', () => { calMonth--; if (calMonth < 0) { calMonth = 11; calYear--; } renderCalendar(); });
  document.getElementById('calNext').addEventListener('click', () => { calMonth++; if (calMonth > 11) { calMonth = 0; calYear++; } renderCalendar(); });
  document.getElementById('calToday').addEventListener('click', () => { calYear = today.getFullYear(); calMonth = today.getMonth(); selectedDate = fmtDate(today); DatePicker.setDate(selectedDate); renderCalendar(); renderDetail(); });

  // Export CSV button listener
  document.getElementById('btnExportCSV').addEventListener('click', exportToCSV);

  // CSV Import logic
  function parse12h(str) {
    if (!str || str === '—' || str.trim() === '') return '';
    const match = str.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (!match) return '';
    let [_, h, m, ampm] = match;
    h = parseInt(h);
    if (ampm.toUpperCase() === 'PM' && h < 12) h += 12;
    if (ampm.toUpperCase() === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }

  document.getElementById('btnImportCSV').addEventListener('click', () => {
    if (!currentUser) { showToast('Please log in first.'); return; }
    document.getElementById('csvFileInput').click();
  });

  document.getElementById('csvFileInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const text = event.target.result;
      const lines = text.split('\n').filter(l => l.trim() !== '');
      if (lines.length < 2) { showToast('CSV is empty.'); return; }

      showToast('Importing data...');
      let imported = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',');
        if (cols.length >= 8) {
          const date = cols[0];
          const amIn = parse12h(cols[1]);
          const amOut = parse12h(cols[2]);
          const pmIn = parse12h(cols[3]);
          const pmOut = parse12h(cols[4]);
          const amHours = cols[5];
          const pmHours = cols[6];
          const dailyTotal = cols[7];

          if (date) {
            const logData = { date, amIn, amOut, pmIn, pmOut, amHours, pmHours, dailyTotal, userId: currentUser.uid };
            // Check if it already exists to prevent duplicates
            const existing = logs.find(l => l.date === date);
            if (!existing) {
              await addDoc(collection(db, "logs"), logData);
              imported++;
            }
          }
        }
      }
      showToast(`Successfully imported ${imported} logs!`);
      e.target.value = ''; // Reset input
    };
    reader.readAsText(file);
  });

  // Delete All
  document.getElementById('btnDeleteAll').addEventListener('click', () => {
    if (!logs.length) { showToast('No logs to delete.'); return; }
    showConfirm('Delete All Logs', `This will permanently delete all ${logs.length} log(s). Are you sure?`, () => {
      logs.forEach(log => {
        if (log.firestoreId) deleteDoc(doc(db, "logs", log.firestoreId));
      });
      showToast('🗑️ All logs deleted.');
    });
  });

  // Form
  document.getElementById('timeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const date = document.getElementById('dateInput').value;
    const amIn = document.getElementById('amIn').dataset.timeValue || '';
    const amOut = document.getElementById('amOut').dataset.timeValue || '';
    const pmIn = document.getElementById('pmIn').dataset.timeValue || '';
    const pmOut = document.getElementById('pmOut').dataset.timeValue || '';
    const { amH, pmH } = calculateDutyHours(date, amIn, amOut, pmIn, pmOut);
    if (amH + pmH === 0) { showToast('⚠️ Enter valid times.'); return; }

    const logData = { date, amIn, amOut, pmIn, pmOut, amHours: amH.toFixed(2), pmHours: pmH.toFixed(2), dailyTotal: (amH + pmH).toFixed(2) };
    if (currentUser) logData.userId = currentUser.uid;

    if (editingLogId) {
      // Update existing log
      const log = logs.find(l => l.id == editingLogId || l.firestoreId == editingLogId);
      if (log && log.firestoreId) {
        updateDoc(doc(db, "logs", log.firestoreId), logData);
      }
      editingLogId = null;
      document.querySelector('.btn-submit').textContent = 'Log Hours';
      showToast('✏️ Log updated!');
    } else {
      logData.id = Date.now(); // Keep numeric ID for backward compat
      addDoc(collection(db, "logs"), logData);
      showToast('✅ Hours logged!');
    }
    const d = new Date(date); calYear = d.getFullYear(); calMonth = d.getMonth(); selectedDate = date;
    resetForm();
  });

  renderCalendar(); renderDetail(); renderStats();
});

function resetForm() {
  editingLogId = null;
  document.querySelector('.btn-submit').textContent = 'Log Hours';
  document.querySelectorAll('.time-display').forEach(el => {
    el.dataset.timeValue = ''; el.querySelector('.time-text').textContent = '-- : --';
    el.classList.remove('has-value'); el.classList.add('empty');
  });
}

function calcH(a, b) { if (!a || !b) return 0; const [iH, iM] = a.split(':').map(Number), [oH, oM] = b.split(':').map(Number); let m = (oH * 60 + oM) - (iH * 60 + iM); return (m < 0 ? m + 1440 : m) / 60; }
function calculateDutyHours(dateStr, amIn, amOut, pmIn, pmOut) {
  let effAmIn = amIn, effAmOut = amOut, effPmIn = pmIn, effPmOut = pmOut;

  const isDILG = currentUserProfile && currentUserProfile.internshipPlace &&
    currentUserProfile.internshipPlace.trim().toLowerCase() === 'department of the interior and local government';

  if (isDILG) {
    if (dateStr) {
      const d = new Date(dateStr + 'T00:00:00');
      const targetDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const feb16 = new Date(2026, 1, 16);
      const mar9 = new Date(2026, 2, 9);

      if (targetDate >= feb16 && targetDate < mar9) {
        if (effAmIn && effAmIn < '08:00') effAmIn = '08:00';
        if (effAmOut && effAmOut > '12:00') effAmOut = '12:00';
        if (effPmIn && effPmIn < '13:00') effPmIn = '13:00';
      } else if (targetDate >= mar9) {
        if (effAmIn && effAmIn < '07:00') effAmIn = '07:00';
        if (effAmOut && effAmOut > '12:00') effAmOut = '12:00';
        if (effPmIn && effPmIn < '13:00') effPmIn = '13:00';
      }
    }
  } else if (currentUserProfile) {
    // Custom user rules
    if (currentUserProfile.earliestAmIn && effAmIn && effAmIn < currentUserProfile.earliestAmIn) effAmIn = currentUserProfile.earliestAmIn;
    if (currentUserProfile.latestAmOut && effAmOut && effAmOut > currentUserProfile.latestAmOut) effAmOut = currentUserProfile.latestAmOut;
    if (currentUserProfile.earliestPmIn && effPmIn && effPmIn < currentUserProfile.earliestPmIn) effPmIn = currentUserProfile.earliestPmIn;
  }
  let amH = calcH(effAmIn, effAmOut);
  if (effAmIn && effAmOut && effAmIn > effAmOut) amH = 0;
  let pmH = calcH(effPmIn, effPmOut);
  return { amH, pmH, totalH: amH + pmH };
}
function fmtDate(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
// function saveData(){localStorage.setItem('internshipLogs',JSON.stringify(logs));} // Deprecated

// Format 24h time string to 12h display
function fmt12h(t) {
  if (!t) return '—';
  const [h, m] = t.split(':').map(Number);
  const hr = h % 12 || 12;
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${hr}:${String(m).padStart(2, '0')} ${ampm}`;
}

// Set a time-display element from a 24h value
function setTimeField(id, val) {
  const el = document.getElementById(id);
  if (val) {
    el.dataset.timeValue = val;
    el.querySelector('.time-text').textContent = fmt12h(val);
    el.classList.remove('empty'); el.classList.add('has-value');
  }
}

function deleteLog(id) {
  showConfirm('Delete Log', 'Are you sure you want to delete this entry?', () => {
    const log = logs.find(l => l.id == id || l.firestoreId == id);
    if (log && log.firestoreId) deleteDoc(doc(db, "logs", log.firestoreId));
    showToast('🗑️ Deleted.');
  });
}

function editLog(id) {
  const log = logs.find(l => l.id == id || l.firestoreId == id);
  if (!log) return;
  editingLogId = id;
  DatePicker.setDate(log.date);
  document.querySelector('.btn-submit').textContent = '✏️ Update Log';
  // Pre-fill time fields from saved raw times
  resetTimeFields();
  if (log.amIn) setTimeField('amIn', log.amIn);
  if (log.amOut) setTimeField('amOut', log.amOut);
  if (log.pmIn) setTimeField('pmIn', log.pmIn);
  if (log.pmOut) setTimeField('pmOut', log.pmOut);
  showToast('✏️ Edit mode — adjust times and submit.');
  document.querySelector('.left-panel').scrollTop = 0;
}

function resetLog(id) {
  showConfirm('Reset Log', 'Reset this day\'s hours to zero?', () => {
    const log = logs.find(l => l.id == id || l.firestoreId == id);
    if (log && log.firestoreId) {
      updateDoc(doc(db, "logs", log.firestoreId), {
        amIn: '', amOut: '', pmIn: '', pmOut: '',
        amHours: '0.00', pmHours: '0.00', dailyTotal: '0.00'
      });
      showToast('🔄 Log reset to zero.');
    }
  });
}

function resetTimeFields() {
  document.querySelectorAll('.time-display').forEach(el => {
    el.dataset.timeValue = ''; el.querySelector('.time-text').textContent = '-- : --';
    el.classList.remove('has-value'); el.classList.add('empty');
  });
}

function exportToCSV() {
  if (!logs.length) { showToast('No logs.'); return; }
  let csv = 'Date,Morning In,Morning Out,Afternoon In,Afternoon Out,AM Hours,PM Hours,Daily Total\n';
  [...logs].sort((a, b) => new Date(a.date) - new Date(b.date)).forEach(l => {
    csv += `${l.date},${fmt12h(l.amIn)},${fmt12h(l.amOut)},${fmt12h(l.pmIn)},${fmt12h(l.pmOut)},${l.amHours},${l.pmHours},${l.dailyTotal}\n`;
  });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'internship_logs.csv'; a.click();
  showToast('📥 Exported!');
}

// ─── CALENDAR ───
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function renderCalendar() {
  document.getElementById('calMonthTitle').textContent = `${MONTHS[calMonth]} ${calYear}`;
  const grid = document.getElementById('calDays'); grid.innerHTML = '';
  const first = new Date(calYear, calMonth, 1).getDay();
  const days = new Date(calYear, calMonth + 1, 0).getDate();
  const todayStr = fmtDate(new Date());

  const logMap = {};
  const taskInfoMap = {}; // { date: { count, firstName } }
  logs.forEach(l => {
    if (!logMap[l.date]) logMap[l.date] = 0;
    logMap[l.date] += parseFloat(l.dailyTotal);
  });
  userTasks.forEach(t => {
    if (!taskInfoMap[t.date]) taskInfoMap[t.date] = { count: 0, firstName: '' };
    taskInfoMap[t.date].count++;
    if (!taskInfoMap[t.date].firstName) taskInfoMap[t.date].firstName = t.text || 'Task';
  });

  // Prev month filler
  const prevDays = new Date(calYear, calMonth, 0).getDate();
  for (let i = first - 1; i >= 0; i--) { const d = document.createElement('div'); d.className = 'cal-day other-month'; d.innerHTML = `<span class="day-num">${prevDays - i}</span>`; grid.appendChild(d); }

  // Current month
  for (let day = 1; day <= days; day++) {
    const ds = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const d = document.createElement('div'); d.className = 'cal-day';
    if (ds === todayStr) d.classList.add('today');
    if (ds === selectedDate) d.classList.add('selected');
    if (logMap[ds]) { d.classList.add('has-log'); d.innerHTML = `<span class="day-num">${day}</span><span class="hours-dot">${logMap[ds].toFixed(1)}h</span>`; }
    else d.innerHTML = `<span class="day-num">${day}</span>`;

    // Task/Event indicator badge (orange — show task name)
    if (taskInfoMap[ds]) {
      const info = taskInfoMap[ds];
      let badgeText = info.firstName;
      if (info.count > 1) badgeText += ` +${info.count - 1}`;
      d.classList.add('has-task');
      d.innerHTML += `<span class="tasks-dot">${badgeText}</span>`;
    }

    const hoverActions = document.createElement('div');
    hoverActions.className = 'cal-hover-actions';
    hoverActions.innerHTML = `
      <button type="button" class="cal-action-btn log-btn" title="Log Hours">⏱</button>
      <button type="button" class="cal-action-btn task-btn" title="Add Task">➕</button>
    `;
    
    hoverActions.querySelector('.log-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      selectedDate = ds;
      DatePicker.setDate(ds);
      renderCalendar(); renderDetail(); if (typeof renderTasks === 'function') renderTasks();
      document.querySelector('.left-panel').scrollTop = 0;
      ClockPicker.startFlow(0);
    });

    hoverActions.querySelector('.task-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      selectedDate = ds;
      DatePicker.setDate(ds);
      renderCalendar(); renderDetail(); if (typeof renderTasks === 'function') renderTasks();
      openNewTaskModal();
    });

    d.appendChild(hoverActions);

    d.addEventListener('click', () => { 
      selectedDate = ds; 
      DatePicker.setDate(ds);
      renderCalendar(); 
      renderDetail(); 
      if (typeof renderTasks === 'function') renderTasks(); 
    });
    grid.appendChild(d);
  }

  // Next month filler
  const total = first + days; const rem = total % 7 === 0 ? 0 : 7 - (total % 7);
  for (let i = 1; i <= rem; i++) { const d = document.createElement('div'); d.className = 'cal-day other-month'; d.innerHTML = `<span class="day-num">${i}</span>`; grid.appendChild(d); }
}

function renderDetail() {
  const c = document.getElementById('dayDetail');
  if (!selectedDate) { c.innerHTML = ''; return; }
  const dayLogs = logs.filter(l => l.date === selectedDate);
  if (!dayLogs.length) { c.innerHTML = `<div class="day-detail"><div class="no-detail">No hours logged for ${selectedDate}</div></div>`; return; }
  let html = '';
  dayLogs.forEach(log => {
    const amInD = fmt12h(log.amIn), amOutD = fmt12h(log.amOut);
    const pmInD = fmt12h(log.pmIn), pmOutD = fmt12h(log.pmOut);
    html += `<div class="day-detail">
      <div class="day-detail-header"><h3>${selectedDate}</h3><span class="total-badge">${log.dailyTotal} hrs</span></div>
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-item-label">Morning In</div><div class="detail-item-value">${amInD}</div></div>
        <div class="detail-item"><div class="detail-item-label">Morning Out</div><div class="detail-item-value">${amOutD}</div></div>
        <div class="detail-item"><div class="detail-item-label">Afternoon In</div><div class="detail-item-value">${pmInD}</div></div>
        <div class="detail-item"><div class="detail-item-label">Afternoon Out</div><div class="detail-item-value">${pmOutD}</div></div>
      </div>
      <div class="detail-grid" style="margin-bottom:12px">
        <div class="detail-item"><div class="detail-item-label">AM Hours</div><div class="detail-item-value">${log.amHours} hrs</div></div>
        <div class="detail-item"><div class="detail-item-label">PM Hours</div><div class="detail-item-value">${log.pmHours} hrs</div></div>
      </div>
      <div class="detail-actions">
        <button class="btn-sm edit" onclick="editLog('${log.firestoreId || log.id}')">${ICONS.edit}Edit</button>
        <button class="btn-sm reset" onclick="resetLog('${log.firestoreId || log.id}')">${ICONS.reset}Reset</button>
        <button class="btn-sm delete" onclick="deleteLog('${log.firestoreId || log.id}')">${ICONS.smTrash}Delete</button>
      </div>
    </div>`;
  });
  c.innerHTML = html;
}

function renderStats() {
  let total = 0, mTotal = 0; const cm = new Date().getMonth(), cy = new Date().getFullYear();
  logs.forEach(l => { const v = parseFloat(l.dailyTotal); total += v; const d = new Date(l.date); if (d.getMonth() === cm && d.getFullYear() === cy) mTotal += v; });
  document.getElementById('totalHours').innerHTML = `${total.toFixed(2)} <span class="stat-unit">hrs</span>`;
  document.getElementById('currentMonthHours').innerHTML = `${mTotal.toFixed(2)} <span class="stat-unit">hrs</span>`;
}

// Expose global functions for module scope
window.editLog = editLog;
window.resetLog = resetLog;
window.deleteLog = deleteLog;
window.exportToCSV = exportToCSV;
// ─── TASK MANAGEMENT ───
function renderTasks() {
  const titleEl = document.getElementById('tasksDateSubtitle');
  const listEl = document.getElementById('tasksList');
  if (!selectedDate) {
    titleEl.textContent = 'Select a date';
    listEl.innerHTML = '<div class="empty-tasks">Select a date to view tasks.</div>';
    return;
  }
  titleEl.textContent = new Date(selectedDate + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });

  const dayTasks = userTasks.filter(t => t.date === selectedDate);
  if (!dayTasks.length) {
    listEl.innerHTML = '<div class="empty-tasks">No tasks for this day.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  dayTasks.forEach(task => {
    const item = document.createElement('div');
    item.className = 'task-item' + (task.completed ? ' completed' : '');

    let meta = '';
    if (task.priority && task.priority !== 'None') meta += `<span class="task-priority-tag task-priority-${task.priority}">${task.priority}</span>`;
    if (task.type === 'event' && task.endDate) meta += `<span>${ICONS.smCal}Until ${task.endDate}</span>`;
    if (task.startTime && !task.isAllDay) meta += `<span>${ICONS.clock}${task.startTime}${task.endTime ? ' - ' + task.endTime : ''}</span>`;
    if (task.location) meta += `<span>${ICONS.pin}${task.location}</span>`;
    if (task.notes || task.url) meta += `<span>${ICONS.file}Notes</span>`;

    item.innerHTML = `
            <input type="checkbox" class="task-cb" ${task.completed ? 'checked' : ''} data-task-id="${task.id}">
            <div class="task-content">
                <span class="task-text">${task.text}</span>
                ${meta ? `<div class="task-meta">${meta}</div>` : ''}
            </div>
            <div class="task-actions">
                <button type="button" class="btn-task-action info" title="Details" data-task-id="${task.id}">${ICONS.info}</button>
                <button type="button" class="btn-task-action gcal" title="Google Calendar" data-task-id="${task.id}">${ICONS.cal}</button>
                <button type="button" class="btn-task-action delete" title="Delete" data-task-id="${task.id}">${ICONS.trash}</button>
            </div>
        `;
    frag.appendChild(item);
  });
  listEl.innerHTML = '';
  listEl.appendChild(frag);
}

// ─── New Task Button ───
function openNewTaskModal() {
  if (!currentUser) { showToast('Please sign in first'); return; }
  if (!selectedDate) { showToast('Please select a date first'); return; }
  document.getElementById('taskDetailId').value = '';
  document.getElementById('taskDetailTitle').value = '';
  document.getElementById('typeTask').checked = true;
  document.getElementById('taskDetailDate').value = selectedDate;
  document.getElementById('taskDetailStartDate').value = selectedDate;
  document.getElementById('taskDetailEndDate').value = selectedDate;
  document.getElementById('taskDetailAllDay').checked = true;
  document.getElementById('taskDetailTimeGroup').style.display = 'none';
  document.getElementById('taskDetailStartTime').value = '';
  document.getElementById('taskDetailEndTime').value = '';
  document.getElementById('taskDetailPriority').value = 'None';
  document.getElementById('taskDetailLocation').value = '';
  document.getElementById('taskDetailUrl').value = '';
  document.getElementById('taskDetailNotes').value = '';
  document.getElementById('rowTaskDate').style.display = 'flex';
  document.getElementById('rowEventStartDate').style.display = 'none';
  document.getElementById('rowEventEndDate').style.display = 'none';
  updateModalTypeUI();
  document.getElementById('taskModalOverlay').style.display = 'flex';
}
document.getElementById('btnNewTask').addEventListener('click', openNewTaskModal);

// ─── Modal Logic ───
const taskModalOverlay = document.getElementById('taskModalOverlay');

function updateModalTypeUI() {
  const isEvent = document.getElementById('typeEvent').checked;
  document.getElementById('rowTaskDate').style.display = isEvent ? 'none' : 'flex';
  document.getElementById('rowEventStartDate').style.display = isEvent ? 'flex' : 'none';
  document.getElementById('rowEventEndDate').style.display = isEvent ? 'flex' : 'none';
}
document.getElementsByName('taskDetailType').forEach(el => el.addEventListener('change', updateModalTypeUI));

document.getElementById('taskDetailAllDay').addEventListener('change', (e) => {
  document.getElementById('taskDetailTimeGroup').style.display = e.target.checked ? 'none' : 'block';
});

document.getElementById('btnCancelTaskDetail').addEventListener('click', () => taskModalOverlay.style.display = 'none');
document.getElementById('btnCloseTaskModal').addEventListener('click', () => taskModalOverlay.style.display = 'none');

document.getElementById('taskDetailsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const existingId = document.getElementById('taskDetailId').value;
  const isEvent = document.getElementById('typeEvent').checked;
  const taskDate = isEvent ? document.getElementById('taskDetailStartDate').value : document.getElementById('taskDetailDate').value;

  const taskData = {
    userId: currentUser.uid,
    date: taskDate,
    text: document.getElementById('taskDetailTitle').value,
    type: isEvent ? 'event' : 'task',
    endDate: isEvent ? document.getElementById('taskDetailEndDate').value : null,
    isAllDay: document.getElementById('taskDetailAllDay').checked,
    startTime: document.getElementById('taskDetailStartTime').value,
    endTime: document.getElementById('taskDetailEndTime').value,
    priority: document.getElementById('taskDetailPriority').value,
    location: document.getElementById('taskDetailLocation').value,
    url: document.getElementById('taskDetailUrl').value,
    notes: document.getElementById('taskDetailNotes').value,
  };
  // Fire-and-forget: close modal instantly, let offline cache handle sync
  if (existingId) {
    updateDoc(doc(db, "tasks", existingId), taskData).catch(err => console.warn('Task update queued:', err.message));
  } else {
    taskData.completed = false;
    taskData.createdAt = Date.now();
    addDoc(collection(db, "tasks"), taskData).catch(err => console.warn('Task create queued:', err.message));
  }
  taskModalOverlay.style.display = 'none';
  selectedDate = taskDate;
  renderCalendar();
  renderDetail();
  renderTasks();
  showToast(existingId ? 'Task updated!' : 'Task created!');
});

// ─── Task Click Handlers ───
document.addEventListener('click', (e) => {
  // Checkbox toggle
  if (e.target.classList.contains('task-cb')) {
    const tid = e.target.getAttribute('data-task-id');
    updateDoc(doc(db, "tasks", tid), { completed: e.target.checked }).catch(console.error);
  }

  // Info button
  const btnInfo = e.target.closest('.btn-task-action.info');
  if (btnInfo) {
    const tid = btnInfo.getAttribute('data-task-id');
    const task = userTasks.find(t => t.id === tid);
    if (!task) return;

    document.getElementById('taskDetailId').value = tid;
    if (task.type === 'event') { document.getElementById('typeEvent').checked = true; }
    else { document.getElementById('typeTask').checked = true; }
    updateModalTypeUI();
    document.getElementById('taskDetailDate').value = task.date;
    document.getElementById('taskDetailStartDate').value = task.date;
    document.getElementById('taskDetailEndDate').value = task.endDate || task.date;
    document.getElementById('taskDetailTitle').value = task.text || '';
    document.getElementById('taskDetailAllDay').checked = task.isAllDay !== false;
    document.getElementById('taskDetailTimeGroup').style.display = task.isAllDay !== false ? 'none' : 'block';
    document.getElementById('taskDetailStartTime').value = task.startTime || '';
    document.getElementById('taskDetailEndTime').value = task.endTime || '';
    document.getElementById('taskDetailPriority').value = task.priority || 'None';
    document.getElementById('taskDetailLocation').value = task.location || '';
    document.getElementById('taskDetailUrl').value = task.url || '';
    document.getElementById('taskDetailNotes').value = task.notes || '';
    taskModalOverlay.style.display = 'flex';
  }

  // Delete button
  const btnDel = e.target.closest('.btn-task-action.delete');
  if (btnDel) {
    const tid = btnDel.getAttribute('data-task-id');
    showConfirm('Delete Task', 'Remove this task?', () => {
      deleteDoc(doc(db, "tasks", tid)).catch(console.error);
    });
  }

  // Google Calendar button
  const btnGcal = e.target.closest('.btn-task-action.gcal');
  if (btnGcal) {
    const tid = btnGcal.getAttribute('data-task-id');
    const task = userTasks.find(t => t.id === tid);
    if (!task) return;
    const dStr = task.date.replace(/-/g, '');
    let datesStr;

    if (task.isAllDay !== false) {
      let endD = new Date(task.type === 'event' && task.endDate ? task.endDate : task.date);
      endD.setDate(endD.getDate() + 1);
      datesStr = `${dStr}/${fmtDate(endD).replace(/-/g, '')}`;
    } else if (task.startTime) {
      const eStr = task.type === 'event' && task.endDate ? task.endDate.replace(/-/g, '') : dStr;
      const eTime = task.endTime || task.startTime;
      datesStr = `${dStr}T${task.startTime.replace(':', '')}00/${eStr}T${eTime.replace(':', '')}00`;
    } else {
      datesStr = `${dStr}T090000Z/${dStr}T100000Z`;
    }

    const details = [];
    if (task.priority && task.priority !== 'None') details.push(`Priority: ${task.priority}`);
    if (task.url) details.push(`Link: ${task.url}`);
    if (task.notes) details.push(`Notes:\n${task.notes}`);

    let url = `https://www.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(task.text)}&dates=${datesStr}`;
    if (task.location) url += `&location=${encodeURIComponent(task.location)}`;
    if (details.length > 0) url += `&details=${encodeURIComponent(details.join('\n\n'))}`;
    window.open(url, '_blank');
  }
});

// Initialization
selectedDate = fmtDate(new Date());
renderCalendar();
renderDetail();
renderTasks();
