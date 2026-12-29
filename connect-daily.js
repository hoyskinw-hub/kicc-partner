// 커넥트 설치일은 서버에서 이미 수신일 전날로 보정됐다. 기기의 시간대와 무관하게 같은 달력을 쓴다.
const pad = n => String(n).padStart(2, '0');
const isoDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const monthStart = s => s.slice(0, 7) + '-01';
const monthLabel = s => s.slice(0, 4) + '년 ' + Number(s.slice(5, 7)) + '월';
const week = ['일','월','화','수','목','금','토'];
const units = n => n.toLocaleString('ko-KR') + '대';

export function monthSeries(data) {
  const { first_day: first, last_day: last, month, days } = data || {};
  if (![first, last, month].every(isoDay) || first > last || monthStart(month) !== month ||
      month < monthStart(first) || month > last || !Array.isArray(days) || days.length > 31) return null;
  const counts = new Map();
  for (const row of days) {
    const {day, qty} = row || {};
    if (!isoDay(day) || monthStart(day) !== month || day < first || day > last || counts.has(day)) return null;
    counts.set(day, Number.isInteger(qty) && qty >= 0 && qty <= 999999999 ? qty : null);
  }
  const options = [];
  const cursor = new Date(monthStart(last));
  while (cursor.toISOString().slice(0, 10) >= monthStart(first)) {
    options.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCMonth(cursor.getUTCMonth() - 1);
  }
  const date = new Date(month);
  const offset = date.getUTCDay();
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  const list = Array.from({length:date.getUTCDate()}, (_, i) => {
    const day = month.slice(0, 8) + pad(i + 1);
    const qty = counts.get(day) ?? null;
    const text = qty !== null ? units(qty) : day > last ? '집계 전' : '미집계';
    return { num:i+1, qty, text, future:day > last, label:(i+1) + '일 (' + week[(offset+i)%7] + ')' };
  });
  const known = list.filter(d => d.qty !== null);
  const peak = Math.max(0, ...known.map(d => d.qty));
  const total = known.length ? known.reduce((s,d) => s + d.qty, 0) : null;
  return { month, last, list, options, offset, peak, total, known:known.length };
}

function display(el, model, change) {
  const { month, last, list, options, offset, peak, total, known } = model;
  const index = options.indexOf(month);
  const cutoff = monthStart(last) === month ? Number(last.slice(8)) : list.length;
  const ticks = [1, 5, 10, 15, 20, 25, list.length];
  const top = Math.max(2, 2 * Math.ceil(peak/2));
  const style = d => d.future ? 'future' : d.qty == null ? 'missing' : d.qty === 0 ? 'zero' : '';
  const active = peak ? list.findIndex(d => d.qty === peak)
    : known ? list.findIndex(d => d.qty === 0) : cutoff - 1;
  el.innerHTML = `<div class="cd-month">
      <button type="button" aria-label="이전 달" data-older ${index === options.length-1 ? 'disabled' : ''}>‹</button>
      <label><select aria-label="조회 연월">${options.map(m =>
        `<option value="${m}" ${m===month?'selected':''}>${monthLabel(m)}</option>`).join('')}</select></label>
      <button type="button" aria-label="다음 달" data-newer ${!index ? 'disabled' : ''}>›</button>
    </div>
    <div class="cd-summary">
      <div><small>${cutoff}일까지 ${known < cutoff ? '집계분 합계' : '설치 합계'}</small><strong>${total == null ? '자료 없음' : units(total)}</strong></div>
      <div class="cd-pick" aria-live="polite"></div>
    </div>
    <div class="cd-graph" aria-hidden="true">
      <div class="cd-axis"><span>${top}</span><span>${top/2}</span><span>0</span></div>
      <div class="cd-plot">${list.map(d => `<div class="cd-col ${style(d)}" title="${d.label} · ${d.text}">
        <i style="height:${d.qty ? 100*d.qty/top : 0}%"></i><small>${ticks.includes(d.num) ? d.num : ''}</small></div>`).join('')}
      </div>
    </div>
    <div class="cd-info">${known ? `<b>집계 ${known}/${cutoff}일</b>` : '<b>집계된 수량 없음</b>'}
      ${known < cutoff ? '<span>– 미집계</span>' : ''}${cutoff < list.length ? '<span>· 집계 전</span>' : ''}<span>단위(대)</span></div>
    <div class="cd-week" aria-hidden="true">${week.map(d=>`<span>${d}</span>`).join('')}</div>
    <div class="cd-dates" role="group" aria-label="${monthLabel(month)} 일별 설치 수량">
      ${list.map(d => `<button type="button" class="${style(d)}" ${d.num===1 ? `style="grid-column:${offset+1}"` : ''}
        aria-label="${d.label} ${d.text}"><small>${d.num}</small><b>${d.qty ?? (d.future ? '·' : '–')}</b></button>`).join('')}
    </div>`;
  const get = s => el.querySelector(s);
  get('[data-older]').onclick = () => change(options[index+1], '[data-older]');
  get('[data-newer]').onclick = () => change(options[index-1], '[data-newer]');
  get('select').onchange = e => {
    const value = e.target.value;
    // 조회 중에 이전 달 수량 위로 새 제목만 먼저 뜨지 않게 한다.
    e.target.value = month;
    change(value, 'select');
  };
  const cells = [...el.querySelectorAll('.cd-dates button')];
  const bars = [...el.querySelectorAll('.cd-col')];
  function select(i) {
    const d = list[i];
    if (!d) return;
    cells.forEach((b,j) => {
      b.tabIndex = i===j ? 0 : -1;
      b.setAttribute('aria-pressed', String(i===j));
      bars[j].classList.toggle('picked', i===j);
    });
    get('.cd-pick').innerHTML = `<small>${d.qty===peak && peak ? '최다 · ' : ''}${d.label}</small><strong>${d.text}</strong>`;
  }
  cells.forEach((cell,i) => {
    cell.onclick = bars[i].onclick = () => select(i);
    cell.onkeydown = e => {
      const next = { ArrowLeft:i-1, ArrowRight:i+1, ArrowUp:i-7, ArrowDown:i+7, Home:0, End:list.length-1 }[e.key];
      if (!cells[next]) return;
      e.preventDefault(); select(next); cells[next].focus();
    };
  });
  select(active);
}

// 휴대폰에서 고정된 머리말과 하단 메뉴 사이에 선택한 달을 맞춘다.
// 조회가 끝나기 전에 다른 탭이나 영역으로 이동한 사용자의 위치는 유지한다.
function revealMonth(el) {
  const tabs = el.closest('#rkBox')?.querySelector('.rk-ctl');
  if (!tabs || el.hidden || !matchMedia('(max-width:640px)').matches) return;
  const top = (document.querySelector('header.top')?.getBoundingClientRect().bottom || 0) + 6;
  const bottom = innerHeight - (document.querySelector('.bnav')?.offsetHeight || 0) - 6;
  const month = el.getBoundingClientRect();
  const controls = tabs.getBoundingClientRect();
  if (controls.top > bottom || month.top < top - 8 || month.bottom <= bottom) return;
  const delta = Math.min(month.bottom - bottom, month.top - top);
  if (delta > 0) window.scrollBy({top:delta, behavior:'instant'});
}

// 카드가 새로 그려지면 이전 계정·화면의 결과를 재사용하지 않는다.
export function bindDaily(el, load) {
  let pending = false, ready = false;
  async function change(month, focus) {
    if (pending) return;
    pending = true;
    el.setAttribute('aria-busy','true');
    if (!ready) el.innerHTML = '<p class="rk-empty" role="status">설치 추이를 불러오는 중…</p>';
    else {
      el.querySelector('.cd-pick').textContent = '조회 중…';
      el.querySelectorAll('.cd-month button,select').forEach(b=>b.disabled=true);
    }
    try {
      const { data, error } = await load(month);
      if (!el.isConnected) return;
      if (error) throw error;
      const model = monthSeries(data);
      if (!model) {
        ready = false;
        el.innerHTML = '<p class="rk-empty" role="status">확인된 설치 자료가 없습니다.</p>';
        return;
      }
      display(el, model, change);
      ready = true;
      revealMonth(el);
      if (focus && !el.hidden) (el.querySelector(focus+':enabled') || el.querySelector('select')).focus({preventScroll:true});
    } catch {
      ready = false;
      el.innerHTML = '<div class="cd-error" role="status">설치 추이를 불러오지 못했습니다. <button class="btn small" type="button">다시 시도</button></div>';
      el.querySelector('button').onclick = () => change(month, 'select');
    } finally {
      pending = false;
      el.removeAttribute('aria-busy');
    }
  }
  return () => ready ? revealMonth(el) : change(null);
}
