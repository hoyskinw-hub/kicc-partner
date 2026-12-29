// 처음 이용하는 사람을 위한 안내 창과 홈 '시작하기' 카드 (총관리자 제외)
//  · 상태는 계정의 user_metadata.start_guide 에 저장하고, 못 하면 이 기기(localStorage)에만 남긴다.
//    {v:1, r:역할, seen:안내 창을 봤음, done:[끝난 일], off:카드 숨김, t:바뀐 시각}
//  · 이 날 전에 가입했고 들어온 기록도 있는 사람은 '기존 사용자' → 자동으로 띄우지 않는다.
const NEW_SINCE = Date.parse('2026-12-29T00:00:00+09:00');

// 처음 여는 화면: 한 화면에 한 가지만. 읽는 설명 대신 지금 할 일을 하나씩 끝내고, 나머지는 홈 '시작하기' 카드로 넘긴다.
//  {id, t:제목, d:설명, need:필요한 메뉴, go:큰 버튼, later:둘째 버튼, list:번호 목록, form:이름·연락처 입력}
const INFO = { id: 'info', t: '이름과 연락처가 맞나요?', d: '본사와 글을 주고받을 때 이 이름이 보입니다.', form: true, go: '맞습니다' };
const STEPS = {
  manager: (me) => [{ id: 'hi', t: `${me.contact_name || '담당자'}님, 반갑습니다`, d: '맡은 대리점의 문의와 가입 신청, 개설 서류를 여기에서 처리합니다.', go: '시작하기' }, INFO,
    { id: 'push', t: '새 문의가 오면 바로 알려 드릴까요?', d: '맡은 대리점이 문의나 가입 신청을 남기면 이 기기로 알림을 보냅니다.', go: '알림 켜기', later: '나중에 하기' }],
  owner: (me, agency) => [{ id: 'hi', t: `${agency} 대표자님, 반갑습니다`, d: '본사 공지와 우리 대리점 자료를 한곳에서 봅니다. 시작하기 전에 잠깐만 확인하겠습니다.', go: '시작하기' }, INFO,
    { id: 'staff', need: 'myagency', t: '함께 쓸 직원이 있나요?', d: '안내 문구를 직원에게 보내세요. 직원이 가입하면 대표자님이 승인하고, 볼 메뉴도 정할 수 있습니다.', msg: true, go: '안내 문구 복사', later: '나중에 하기' }],
  staff: (me, agency) => [{ id: 'hi', t: `${me.contact_name || '직원'}님, 반갑습니다`, d: `${agency}에 필요한 본사 공지와 자료를 한곳에서 봅니다.`, go: '시작하기' }, INFO],
  prospect: (me) => [{ id: 'hi', t: `${me.contact_name || '대표자'}님, 반갑습니다`, d: '대리점 개설 신청을 여기에서 합니다. 저장한 내용은 다음에 이어서 쓸 수 있습니다.', go: '다음' },
    { id: 'order', t: '신청은 이 순서로 합니다', list: ['기본 정보 입력', '결격사유 확인', '서류 인쇄 후 도장 찍기', '사본 올리기', '원본을 우편으로 보내고 발송 정보 입력', '본사에 제출하기'], go: '다음' },
    { id: 'mail', t: '신분증은 여기에 올리지 마세요', d: '아래 서류는 우편으로만 받습니다.', bullets: ['신분증', '주민등록등본', '인감증명서', '재산세 과세증명서', '법인 서류'], go: '확인하고 시작하기' }],
};
// 할 일: [이름, 무엇을, 설명, 필요한 메뉴, 끝나는 조건(open=화면을 열면 / data=실제로 하면)]
const TODO = {
  manager: [['info', '내 이름·연락처 확인', '내 정보 창에서 봅니다'], ['push', '휴대폰 알림 켜기', '알림을 켜면 끝납니다'],
    ['mine', '담당 대리점 확인', '대리점 활동에서 봅니다', 'activity', 'open'], ['users', '가입 승인 열어보기', '새 가입 신청을 처리합니다', 'users', 'open'], ['inbox', '최근 문의 열어보기', '대리점 질문에 답합니다', 'inbox', 'open']],
  owner: [['info', '내 정보 확인', '이름과 연락처를 봅니다'], ['notices', '공지 보기', '본사 소식을 확인합니다', 'notices', 'open'], ['staff', '직원에게 가입 안내 보내기', '안내 문구를 복사해 보냅니다', 'myagency', 'data'],
    ['seal', '날인 이미지 등록', '전자계약에 쓸 도장입니다', 'contracts', 'data'], ['board', '1:1 문의 사용해 보기', '담당자에게 묻는 곳입니다', 'board', 'open']],
  staff: [['info', '내 정보 확인', '이름과 연락처를 봅니다'], ['notices', '공지 보기', '본사 소식을 확인합니다', 'notices', 'open'], ['library', '자료실 보기', '안내와 매뉴얼이 있습니다', 'library', 'open'],
    ['board', '1:1 문의 사용해 보기', '담당자에게 묻는 곳입니다', 'board', 'open']],
};

export function startGuide({ sb, esc, safeLS, toast, getMe, getPush, openInfo, openPush, agency, invite, enablePush, pushReady, saveInfo }) {
  let uid = null, noted = null, state = null, tabs = new Set(), go = () => {};
  let auto = false, close = null, finished = false, card = null, timer = null, dirty = false;
  const role = () => { const me = getMe(); return me?.role === 'manager' ? 'manager' : me?.role === 'prospect' ? 'prospect' : me?.role === 'agency' ? (me.agency_role === 'owner' ? 'owner' : 'staff') : null; };
  const lsKey = () => `portal_start_${uid}`;
  const clean = (x) => (x && typeof x === 'object' && x.v === 1 ? { v: 1, r: String(x.r || ''), seen: x.seen ? 1 : 0, off: x.off ? 1 : 0, done: Array.isArray(x.done) ? x.done.filter((k) => typeof k === 'string').slice(0, 20) : [], t: Number(x.t) || 0 } : null);
  const fresh = () => ({ v: 1, r: role(), seen: 0, off: 0, done: [], t: Date.now() });
  const items = () => (TODO[role()] || []).filter(([, , , tab]) => !tab || tabs.has(tab));
  const left = () => items().filter(([k]) => !state.done.includes(k)).length;

  // 이 기기에 남은 상태. 같은 브라우저의 다른 탭이 더 최근에 바꿨으면 그쪽을 따른다
  const local = () => { try { return clean(JSON.parse(safeLS.get(lsKey()) || 'null')); } catch { return null; } };
  function pull() { const l = state && local(); if (l && l.t > state.t) state = l; }

  // ── 저장: 이 기기에는 바로, 계정에는 모아서 한 번
  function changed(wait) {
    state.t = Date.now(); dirty = true; safeLS.set(lsKey(), JSON.stringify(state));
    clearTimeout(timer); timer = setTimeout(sync, wait);
  }
  async function sync() {
    clearTimeout(timer); timer = null;
    if (!dirty || !state) return;
    dirty = false; const id = uid, data = { ...state };
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (session?.user?.id === id) await sb.auth.updateUser({ data: { start_guide: data } });   // 실패해도 이 기기에 남아 있어 다음 접속 때 다시 보낸다
    } catch { /* 이 기기 저장으로 대신 */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) sync(); });

  // 접속해서 처음 읽은 프로필로 한 번만 판단한다 (그 뒤에는 방문 기록이 써져 '처음'인지 알 수 없다)
  function note(user) {
    const me = getMe();
    if (uid === me.id) return noted;
    reset(); uid = me.id;
    return (noted = decide(me, user).catch(() => { state = null; }));
  }
  async function decide(me, user) {
    if (!role()) return;
    const mine = local(), saved = clean(user?.user_metadata?.start_guide);
    const cur = mine && mine.t > (saved?.t || 0) ? mine : saved;
    if (cur && !(cur.r === 'prospect' && role() !== 'prospect')) {   // 신규 대리점이 정식 대리점이 되면 화면이 달라져 새로 안내
      state = cur;
      if (cur === mine && cur.seen) { dirty = true; timer = setTimeout(sync, 5000); }
      return;
    }
    if (!cur && me.last_seen_at && !(Date.parse(me.created_at) >= NEW_SINCE)) return;
    if (role() === 'prospect') {
      const { data, error } = await sb.from('onboard_apps').select('id').eq('user_id', me.id).limit(1);
      if (error || data.length || uid !== me.id) return;
    }
    state = fresh(); safeLS.set(lsKey(), JSON.stringify(state));
  }
  function reset() {
    close?.(false); clearTimeout(timer);
    uid = null; noted = null; state = null; auto = false; finished = false; card = null; timer = null; dirty = false;
  }

  // ── 처음 여는 화면 (휴대폰은 전체 화면, 컴퓨터는 가운데 창)
  function open(replay = false) {
    if (!STEPS[role()] || close) return;
    const all = STEPS[role()](getMe(), agency());
    if (!replay) auto = true;
    const back = document.activeElement, wrap = document.createElement('div'); let at = 0, busy = false, copied = false;
    // 필요 없는 단계는 그때그때 건너뛴다: 꺼진 메뉴, 이미 켰거나 이 기기에서 못 켜는 알림
    const ok = (s) => (!s.need || tabs.has(s.need)) && (s.id !== 'push' || (pushReady() && !['on', 'blocked'].includes(getPush())));
    const move = (d) => { let i = at + d; while (all[i] && !ok(all[i])) i += d; return i; };
    wrap.className = 'modal-bg sg-bg';
    wrap.innerHTML = `<form class="modal card sg" role="dialog" aria-modal="true" aria-labelledby="sgT" novalidate>
      <div class="sg-head"><button type="button" class="sg-back" data-prev aria-label="이전"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
        <div class="sg-bar" role="progressbar" aria-label="진행" aria-valuemin="1"><i></i></div><button type="button" class="link sg-skip" data-skip>건너뛰기</button></div>
      <div class="sg-body" aria-live="polite"></div>
      <div class="sg-foot"><button class="btn primary" data-next></button><button type="button" class="link sg-later" data-later></button></div></form>`;
    const q = (s) => wrap.querySelector(s), next = q('[data-next]'), later = q('[data-later]'), body = q('.sg-body');
    const show = () => {
      const s = all[at], me = getMe(), seq = all.filter((x, i) => i === at || ok(x)), n = seq.indexOf(s) + 1, last = move(1) >= all.length;
      wrap.querySelector('.sg').dataset.step = s.id;
      body.innerHTML = `<div class="sg-step">처음 안내　${n} / ${seq.length}</div><h3 id="sgT" tabindex="-1">${esc(s.t)}</h3>${s.d ? `<p>${esc(s.d)}</p>` : ''}
        ${s.form ? `<label class="field"><span>이름</span><input type="text" name="sgName" maxlength="30" autocomplete="off" value="${esc(me.contact_name || '')}" ${me.role === 'manager' ? 'readonly' : ''}></label>
          <label class="field"><span>연락처</span><input type="tel" name="sgPhone" maxlength="20" autocomplete="off" value="${esc(me.phone || '')}"></label>${me.role === 'manager' ? '<p class="sg-hint">이름이 다르면 총관리자에게 알려 주세요.</p>' : ''}` : ''}
        ${s.msg ? `<div class="sg-msg">${esc(invite())}</div>` : ''}
        ${s.list ? `<ol>${s.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}${s.bullets ? `<ul>${s.bullets.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
      body.scrollTop = 0;
      const bar = q('.sg-bar'); bar.setAttribute('aria-valuenow', n); bar.setAttribute('aria-valuemax', seq.length); bar.setAttribute('aria-valuetext', `${seq.length}단계 중 ${n}단계`); bar.firstElementChild.style.width = `${(n / seq.length) * 100}%`;
      q('[data-prev]').style.visibility = at ? '' : 'hidden'; q('[data-skip]').style.visibility = last && (s.later || !s.form) ? 'hidden' : '';
      next.textContent = replay && last && s.id === 'mail' ? '닫기' : s.go; later.textContent = s.later || ''; later.hidden = !s.later; copied = false;
      if (s.form) body.oninput = () => { next.textContent = changedInfo() ? '저장하고 계속' : s.go; }; else body.oninput = null;
      // 휴대폰은 제목에 초점(버튼에 테두리가 남지 않게), 컴퓨터는 Enter로 넘기도록 버튼에
      (matchMedia('(pointer: coarse)').matches ? q('#sgT') : next).focus({ preventScroll: true });
    };
    const val = (n) => q(`[name=${n}]`).value.trim();
    const changedInfo = () => { const me = getMe(); return val('sgName') !== (me.contact_name || '') || val('sgPhone') !== (me.phone || ''); };
    const forward = () => { const i = move(1); if (i < all.length) { at = i; return show(); }
      close(); if (!replay && home) toast("준비가 끝났습니다. 홈의 '시작하기'를 이어서 해 보세요."); };
    // 큰 버튼: 이 단계의 일을 실제로 끝내고 넘어간다
    const act = async () => {
      const s = all[at];
      if (s.id === 'info') {
        if (!val('sgName')) { q('[name=sgName]').focus(); throw new Error('이름을 적어 주세요.'); }
        if (changedInfo()) await saveInfo(val('sgName'), val('sgPhone'));
        done('info');
      } else if (s.id === 'push') { await enablePush(); toast('이 기기에서 알림을 받습니다.'); done('push'); }
      else if (s.id === 'staff' && !copied) {
        try { await navigator.clipboard.writeText(invite()); } catch { getSelection().selectAllChildren(q('.sg-msg')); throw new Error('복사하지 못했습니다. 문구를 길게 눌러 직접 복사해 주세요.'); }
        copied = true; done('staff'); toast('복사했습니다. 카카오톡에 붙여 넣어 보내세요.'); next.textContent = '완료'; later.hidden = true; return;
      }
      forward();
    };
    const onKey = (e) => {
      if (!wrap.isConnected) return document.removeEventListener('keydown', onKey, true);
      if (e.key === 'Escape') { e.preventDefault(); return close(); }
      if (e.key !== 'Tab') return;
      const f = [...wrap.querySelectorAll('button, input')].filter((b) => !b.hidden && b.style.visibility !== 'hidden'), i = f.indexOf(document.activeElement);
      e.preventDefault(); f[(i < 0 ? 0 : i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    };
    // 휴대폰 뒤로가기: 화면 쪽에서 창을 지우므로 여기서는 본 것으로만 처리
    const onPop = () => close?.();
    close = (seen = true) => {
      close = null; wrap.remove(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('popstate', onPop);
      if (seen) pull();
      if (seen && state && !state.seen) { state.seen = 1; changed(300); }
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
    q('form').onsubmit = async (e) => {
      e.preventDefault(); if (busy) return; busy = true; next.disabled = true;
      try { await act(); } catch (err) { toast(err?.message || String(err), true); }
      busy = false; next.disabled = false; if (wrap.isConnected && document.activeElement === document.body) next.focus({ preventScroll: true });
    };
    q('[data-skip]').onclick = () => close();
    q('[data-prev]').onclick = () => { if (busy) return; at = move(-1); show(); };
    later.onclick = () => { if (!busy) forward(); };
    document.addEventListener('keydown', onKey, true); window.addEventListener('popstate', onPop);
    document.body.appendChild(wrap); show();
  }
  function replay() {
    if (role() !== 'prospect') {
      if (!state) state = { ...fresh(), seen: 1 };
      if (!left()) state.done = [];
      state.off = 0; state.seen = 1; finished = false;
      changed(300);
      const main = document.querySelector('#main'); if (main && home) showCard(main, home);
    }
    open(true);
  }

  // ── 홈 '시작하기' 카드
  let home = null;   // 홈이 열려 있을 때만: { staff: 승인된 직원이 있는지 }
  function showCard(main, info) {
    pull(); home = info; main.querySelector('.sg-card')?.remove(); card = null;
    if (!state || role() === 'prospect' || (state.off && !finished) || !items().length) return;
    card = document.createElement('section'); card.className = 'card sg-card'; card.setAttribute('aria-label', '시작하기');
    card.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.sgoff !== undefined) {
        if (!finished) { state.off = 1; changed(300); toast('숨겼습니다. 화면 위 이름을 누르면 다시 볼 수 있습니다.'); }
        finished = false; card.remove(); card = null; return;
      }
      const it = items().find(([k]) => k === b.dataset.sg);
      if (it[0] === 'info') return openInfo();
      if (it[0] === 'push') { if (getPush() === 'unsupported') done('push'); return openPush(); }   // 알림을 못 쓰는 기기는 설명을 보면 끝
      go(it[3]);
    };
    main.prepend(card); draw();
    if (info.staff) done('staff');
    refresh();
    if (role() === 'owner' && tabs.has('contracts') && !state.done.includes('seal')) {
      const id = uid;
      Promise.resolve(sb.from('agency_seals').select('status').eq('agency_code', getMe().agency_code).maybeSingle())
        .then(({ data }) => { if (id === uid && data && data.status !== 'rejected') done('seal'); }).catch(() => {});
    }
  }
  function draw() {
    if (!card?.isConnected) return;
    const list = items(), n = list.length - left(), end = n === list.length, focus = card.contains(document.activeElement) ? document.activeElement.dataset.sg : null;
    if (end && !state.off) { state.off = 1; finished = true; changed(300); }
    card.innerHTML = `<div class="sg-top"><h3>시작하기 <span class="sg-n">${n}/${list.length}</span></h3><button type="button" class="link" data-sgoff>${end ? '닫기' : '그만 보기'}</button></div>
      ${end ? '<p>모두 마쳤습니다. 이 카드는 다음부터 보이지 않습니다.</p>' : '<p>하나씩 눌러 보세요. 끝낸 일은 체크됩니다.</p>'}
      <ul>${list.map(([k, t, d]) => { const ok = state.done.includes(k); return `<li><button type="button" class="sg-it${ok ? ' ok' : ''}" data-sg="${k}"><span class="sg-ck" aria-hidden="true"></span><span><b>${esc(t)}</b><small>${ok ? '완료' : esc(d)}</small></span></button></li>`; }).join('')}</ul>`;
    if (focus) card.querySelector(`[data-sg="${focus}"]`)?.focus();
  }
  function done(k) {
    pull();
    if (!state || state.off || state.done.includes(k) || !items().some((x) => x[0] === k)) return;
    state.done.push(k); changed(20000); draw();
  }
  const refresh = () => { if (getPush() === 'on') done('push'); };

  // 화면이 바뀔 때마다: 지금 화면과 이 사람에게 보이는 메뉴
  function visit(tab, keys, goTab) {
    tabs = new Set(keys); go = goTab;
    if (tab !== 'home') { home = null; card = null; finished = false; }
    items().filter((x) => x[4] === 'open' && x[3] === tab).forEach((x) => done(x[0]));
  }
  return { note, reset, visit, open, replay, done, refresh, card: (main, info) => { try { showCard(main, info); } catch (e) { console.warn('시작하기 카드', e); } },
    on: () => !!role(), due: () => !!state && !state.seen && !auto, quiet: () => auto };
}
