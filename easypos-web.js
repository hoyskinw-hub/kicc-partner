import RFB from './vendor/novnc/core/rfb.js';

export async function openTrial(main, {sb, user, esc, liveSearch, photo, endpoint}) {
  main.innerHTML = `<section class="ep-web">
    <header class="ep-top"><h2>이지포스 상품등록</h2>
      <button class="btn small" data-end hidden>연결 종료</button></header>
    <ol class="ep-trail" aria-label="등록 순서">
      <li aria-current="step">로그인</li><li>매장 선택</li><li>상품 등록</li><li>터치키</li>
    </ol>
    <div class="card ep-work">
      <div data-welcome>
        <h3>이지포스 대리점 계정으로 로그인</h3>
        <form data-login>
          <label class="field"><span>이지포스 아이디</span><input name="epid" type="text" maxlength="40"
            autocomplete="section-easypos username" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next"></label>
          <label class="field"><span>이지포스 비밀번호</span><span class="ep-secret"><input name="eppw" type="password" maxlength="20"
            autocomplete="section-easypos current-password" enterkeyhint="go">
            <button type="button" class="btn small" data-show aria-pressed="false">보기</button></span></label>
          <label class="ep-keep"><input type="checkbox" name="keep"> 아이디 기억</label>
          <button class="btn primary block" data-signin>로그인하고 매장 불러오기</button>
          <p class="ep-hint">파트너센터 비밀번호가 아니라 이지포스 비밀번호입니다. 비밀번호는 이지포스 로그인에 한 번만 쓰고 저장하지 않습니다.</p>
        </form>
        <button class="btn ghost" data-start>이지포스 화면에서 직접 로그인</button>
        <small>총관리자 전용 · 여러 곳에서 동시에 쓸 수 있습니다. 로그인은 5분 안에 마쳐 주세요. 3분 넘게 쓰지 않으면 기다리는 곳에 자리를 넘길 수 있고, 10분간 활동이 없거나 연결 후 30분이 지나면 종료됩니다.</small>
      </div>
      <div role="status" aria-live="polite"></div>
      <div data-steps></div>
    </div>
    <div class="card ep-remote" hidden>
      <div data-toolbar><b>이지포스 로그인</b> <span>smart.easypos.net</span>
        <button class="btn small" data-size>확대</button>
        <button class="btn small" data-keyboard>키보드</button>
        <button class="btn small" data-tabkey>Tab</button>
        <button class="btn small" data-return>Enter</button></div>
      <div class="ep-scroll"><div class="ep-display"></div></div>
      <textarea aria-label="이지포스 원격 키보드" autocomplete="off" autocapitalize="off" spellcheck="false" class="ep-keys"></textarea>
      <small>작으면 확대 후 화면을 끌어 이동하세요. 글자를 입력할 곳을 터치하고 키보드를 누르세요. 비밀번호는 공식 화면에만 입력하세요. 창을 닫거나 다른 메뉴로 이동하면 연결이 종료됩니다.</small>
    </div></section>`;
  const root = main.querySelector('.ep-web'), get = q => root.querySelector(q);
  const steps = get('[data-steps]'), remote = get('.ep-remote'), status = get('[role=status]');
  const start = get('[data-start]'), end = get('[data-end]'), display = get('.ep-display');
  let heartbeat, lastInput = Date.now(), session, socket, rfb, busy = false, opening, waiting, entered = false, target, item, code, image = '';
  const welcome = get('[data-welcome]'), login = get('[data-login]');
  const {epid:account, eppw:secret} = login.elements;
  // Kept for this connection only: the choices of the last product in this store, and step times.
  let last = {}, banner = '', marks = {};
  const since = t => ((performance.now() - t) / 1000).toFixed(1) + '초';
  const tell = (text, state = '') => {
    status.textContent = text;
    status.dataset.state = state;
  };
  function progress(n) {
    root.querySelectorAll('.ep-trail li').forEach((el, i) => {
      if (i === n) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
      el.classList.toggle('ep-done', i < n);
    });
    root.scrollIntoView({block:'start'});
  }
  const click = (q, fn) => get(q).addEventListener('click', fn);

  async function token() {
    const {data:{session:s}} = await sb.auth.getSession();
    if (s?.user.id !== user) throw Error();
    return 'Bearer ' + s.access_token;
  }
  async function request(data) {
    const res = await fetch(endpoint + '/action',{credentials:'omit', referrerPolicy:'no-referrer',method:'POST', redirect:'error', cache:'no-store',
      headers:{'Content-Type':'application/json','X-Partner-Session':await token(),'X-Trial':session || ''},
      body:JSON.stringify(data)});
    return res.json();
  }
  for (const type of ['pointerdown','keydown','input']) {
    root.addEventListener(type, () => {
      const back = Date.now() - lastInput > 30000;
      lastInput = Date.now();
      if (back) beat();     // The place is given away only while nobody is here.
    }, true);
  }
  function beat() {
    if (busy || !session || !rfb) return;
    const ws = socket, idle = Math.round((Date.now() - lastInput) / 1000);
    if (idle > 600) return stop();
    request({op:'active', idle}).then(r => { if (socket === ws && r.status === 'denied') stop(); })
      .catch(() => { if (socket === ws) stop(); });
  }
  function stop() {
    clearInterval(heartbeat);
    socket?.close();
    socket = rfb = session = target = item = code = null;
    image = banner = '';
    opening = waiting = null;
    entered = false;
    secret.value = '';
    login.inert = false;
    last = {};
    marks = {};
    display.replaceChildren();
    display.classList.remove('ep-large');
    get('[data-size]').textContent = '확대';
    steps.replaceChildren();
    remote.hidden = end.hidden = true;
    welcome.hidden = false;
    progress(0);
    tell('연결이 종료됐습니다. 처리 중이던 상품은 등록 여부를 확인한 뒤 다시 시도하세요.');
  }
  const observer = new MutationObserver(() => {
    if (!root.isConnected) { observer.disconnect(); stop(); }
  });
  observer.observe(document.body, {subtree:true,childList:true});
  const messages = {
    denied:'총관리자 권한과 로그인 유효 시간을 확인하세요.',
    full:'지금은 동시에 쓸 수 있는 자리가 모두 찼습니다. 잠시 후 다시 시도하세요.',
    busy:'다른 작업이 진행 중입니다. 잠시 후 다시 시도하세요.',
    category:'상품 분류 또는 과세 설정을 확인하지 못했습니다. 분류를 다시 선택하세요.',
    duplicate:'이미 요청한 작업입니다. 중복 등록을 막기 위해 중단했습니다.',
    item:'같은 상품이 있거나 입력 정보를 확인하지 못했습니다. 상품명과 판매가를 확인하세요.',
    select:'매장을 열지 못했습니다. 같은 매장을 한 번 더 눌러 주세요.',
    gone:'이지포스 목록에서 이 매장을 찾지 못했습니다. 매장을 다시 불러와 주세요.',
    query:'이지포스 조회가 오래 걸려 멈췄습니다. 잠시 후 다시 시도하세요.',
    enter:'이지포스가 매장 화면으로 넘어가지 않았습니다. 같은 매장을 한 번 더 눌러 주세요.',
    menu:'매장은 열렸지만 상품등록 메뉴까지 가지 못했습니다. 같은 매장을 한 번 더 눌러 주세요.',
    password:'이 매장은 이지포스에서 비밀번호 변경 창을 먼저 처리해야 합니다. 비밀번호는 바꾸지 않았습니다.',
    name:'열린 매장의 이름이 목록과 달라 멈췄습니다. 저장된 것은 없습니다.',
    leave:'매장 목록으로 돌아가지 못했습니다. 연결을 종료하고 다시 로그인하세요.',
    layout:'이 매장은 터치키 배열이 6×5가 아니라 여기서 배치할 수 없습니다. 이지포스에서 넣어 주세요.',
    lookup:'터치키 상품 목록에서 방금 등록한 상품을 찾지 못했습니다.',
    login:'이지포스에 로그인하지 못했습니다. 아이디와 비밀번호를 확인하세요.',
    session:'이미 접속 중인 계정입니다.',
    attempts:'로그인에 여러 번 실패해 멈췄습니다. 계정 잠김을 막기 위해 비밀번호를 확인한 뒤 연결 종료 후 다시 시작하세요.',
    challenge:'이지포스에서 추가 확인이 필요합니다. 아래 이지포스 화면에서 이어서 진행하세요.',
    exists:'이미 등록된 상품명입니다. 이름을 바꿔 주세요.',
    similar:'이름이 비슷한 상품이 함께 조회돼 안전하게 등록할 수 없습니다. 이름을 더 구체적으로 적어 주세요.',
    draft:'상품명 중복 여부와 신규 상품 정보를 확인하지 못했습니다. 저장하지 않았습니다.',
    groups:'터치키 분류를 불러오지 못했습니다. 상품은 등록됐습니다.',
    grid:'빈 위치를 확인하지 못했습니다. 다른 분류를 선택하거나 다시 조회하세요.',
    key:'터치키 반영 여부를 확인하지 못했습니다. 다시 배치하기 전에 포스에서 확인하세요.',
    photo:'사진 반영 여부를 확인하지 못했습니다. 상품은 등록됐습니다.',
    save:'저장 결과를 확인하지 못했습니다. 다시 등록하지 말고 결과만 조회하세요.',
    saved:'상품이 아직 확인되지 않습니다. 잠시 후 결과만 다시 조회하세요.'
  };
  async function run(data, done, message = '처리하고 있습니다…', rejected) {
    if (busy) return;
    const activeSession = session;
    busy = steps.inert = start.disabled = end.disabled = true;
    tell(message, 'busy');
    const error = messages[data.op] || '작업을 마치지 못했습니다. 연결 상태를 확인하세요.';
    try {
      const result = await request(data);
      if (session !== activeSession || !root.isConnected) return;
      if (!result.ok) {
        if (result.status === 'denied') stop();
        else if (rejected) rejected(result.status, result);
        tell((messages[result.status] || error) + (result.detail ? ' (' + result.detail + ')' : ''), 'error');
        return;
      }
      tell('');
      if (done) await done(result);
      return result;
    } catch {
      if (session === activeSession && root.isConnected) tell(error, 'error');
    } finally {
      busy = steps.inert = start.disabled = end.disabled = false;
    }
  }
  click('[data-end]', () => { if (confirm('이지포스 연결을 종료할까요? 저장 전 입력은 사라집니다.')) stop(); });
  click('[data-size]', () => {
    if (!rfb) return;
    const expanded = display.classList.toggle('ep-large');
    rfb.scaleViewport = !expanded;
    rfb.clipViewport = expanded;
    rfb.dragViewport = expanded;
    get('[data-size]').textContent = expanded ? '축소' : '확대';
  });
  const keyboard = get('.ep-keys');
  click('[data-keyboard]', () => keyboard.focus({preventScroll:true}));
  click('[data-tabkey]', () => rfb?.sendKey(0xff09,'Tab'));
  click('[data-return]', () => rfb?.sendKey(0xff0d,'Enter'));
  keyboard.addEventListener('beforeinput', e => {
    if (e.isComposing) return;
    if (e.inputType === 'deleteContentBackward') rfb?.sendKey(0xff08,'Backspace');
    if (e.inputType === 'insertLineBreak') rfb?.sendKey(0xff0d,'Enter');
  });
  keyboard.addEventListener('input', e => {
    if (e.isComposing) return;
    for (const ch of keyboard.value.replace(/\n/g,'')) {
      const n = ch.codePointAt(0);
      rfb?.sendKey(n < 256 ? n : 0x01000000 + n, 'Unidentified');
    }
    keyboard.value = '';
  });
  // One connection for both ways of signing in. It opens while the operator is still typing.
  function connect() {
    if (opening) return opening;
    const mine = opening = (async () => {
      const result = await request({op:'start'});
      if (opening !== mine || !root.isConnected) throw Error();
      if (!result.ok) throw Error(result.status);
      session = result.session;
      const bearer = await token();
      if (opening !== mine || !root.isConnected) throw Error();
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(endpoint.replace(/^https:/, 'wss:') + '/screen');
        socket = ws;
        ws.addEventListener('close', e => {
          reject(Error());
          if (ws !== socket) return;
          stop();
          if (e.code === 4001) tell('3분 넘게 쓰지 않아 기다리던 다른 곳에 자리를 넘겼습니다. 다시 로그인하면 이어서 쓸 수 있습니다. 마지막 상품은 등록 여부를 확인하세요.');
        });
        ws.addEventListener('open', () => {
          if (socket !== ws) return;
          ws.send(JSON.stringify({session,token:bearer}));
          rfb = new RFB(display, ws);
          rfb.scaleViewport = true;
          rfb.addEventListener('connect', () => {
            if (socket !== ws) return;
            end.hidden = false;
            lastInput = Date.now();
            heartbeat = setInterval(beat, 60000);
            resolve();
          });
        });
      });
    })();
    mine.catch(() => { if (opening === mine) opening = null; });
    return mine;
  }
  // Every place is taken: keep asking, so the operator does not have to press again.
  async function opened(message) {
    const mine = waiting = {}, until = Date.now() + 600000;
    try {
      while (true) {
        try {
          await connect();
          return true;
        } catch (e) {
          if (waiting !== mine || !root.isConnected) return false;
          if (e.message !== 'full' || Date.now() > until) throw e;
          end.hidden = false;
          tell('지금 쓰는 곳이 많아 순서를 기다리고 있습니다. 이 화면을 열어 두면 자리가 나는 대로 자동으로 연결합니다.', 'busy');
          await new Promise(resolve => setTimeout(resolve, 4000));
          if (waiting !== mine || !root.isConnected) return false;
          lastInput = Date.now();
        }
      }
    } catch (e) {
      end.hidden = true;
      if (root.isConnected) tell(messages[e.message] || '이지포스에 연결하지 못했습니다. 잠시 후 다시 시도하세요.', 'error');
      return false;
    } finally {
      if (waiting === mine) {
        waiting = null;
        if (session) tell(message, 'busy');
      }
    }
  }
  function official(text) {
    welcome.hidden = true;
    remote.hidden = false;
    directory();
    tell(text);
  }
  start.addEventListener('click', async () => {
    if (busy) return;
    busy = start.disabled = login.inert = true;
    tell('로그인 화면을 연결하고 있습니다…', 'busy');
    const ok = await opened('로그인 화면을 연결하고 있습니다…');
    busy = start.disabled = login.inert = false;
    if (ok && session) official('대리점 계정으로 로그인하면 관리 매장을 자동으로 불러옵니다.');
  });
  // Only the account name is remembered, and only on this device.
  const remembered = 'ep_dealer_id';
  try { account.value = localStorage.getItem(remembered) || ''; } catch {}
  login.elements.keep.checked = true;
  login.addEventListener('focusin', () => connect().catch(() => {}));
  click('[data-show]', () => {
    const shown = secret.type === 'text';
    secret.type = shown ? 'password' : 'text';
    get('[data-show]').textContent = shown ? '보기' : '숨기기';
    get('[data-show]').setAttribute('aria-pressed', String(!shown));
  });
  account.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); secret.focus(); }
  });
  login.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const id = account.value.trim();
    if (!id || !secret.value) {
      tell('이지포스 아이디와 비밀번호를 입력하세요.', 'error');
      return (id ? secret : account).focus();
    }
    const send = async force => {
      try { return await request({op:'login', id, pw:secret.value, force}); } catch { return {}; }
    };
    busy = start.disabled = login.inert = true;
    tell('이지포스에 로그인하고 있습니다…', 'busy');
    let result;
    if (await opened('이지포스에 로그인하고 있습니다…')) {
      const active = session;
      result = await send(false);
      if (result.status === 'session' && session === active
          && confirm((result.detail || messages.session) + '\n\n계속 로그인할까요?')) result = await send(true);
      if (session !== active || !root.isConnected) result = null;
    }
    secret.value = '';
    secret.type = 'password';
    busy = start.disabled = login.inert = false;
    if (!result) return;
    if (result.ok) {
      try {
        if (login.elements.keep.checked) localStorage.setItem(remembered, id);
        else localStorage.removeItem(remembered);
      } catch {}
      welcome.hidden = true;
      directory();
      tell('로그인했습니다. 관리 매장을 불러오고 있습니다…', 'busy');
    } else if (result.status === 'denied') stop();
    else if (result.status === 'challenge') official(messages.challenge + (result.detail ? ' (' + result.detail + ')' : ''));
    else {
      tell((messages[result.status] || messages.login) + (result.detail ? ' (' + result.detail + ')' : ''), 'error');
      secret.focus();
    }
  });
  function directory() {
    const id = session;
    const stores = new Map();
    let pending, queued, finished = false, timer, failures = 0, limit = 50;
    const current = () => session === id && root.isConnected && !target;
    steps.innerHTML = `<div data-picker hidden>
      <h3>어느 매장에 등록할까요?</h3>
      <form class="ep-line"><input aria-label="매장명 또는 매장코드" type="search"
        placeholder="매장명 또는 6자리 코드" enterkeyhint="search" autocomplete="off" maxlength="100">
        <button class="btn primary">검색</button></form>
      <small data-count></small><div class="ep-shops"></div></div>
      <button class="btn ghost" data-retry hidden>매장 다시 불러오기</button>`;
    const picker = get('[data-picker]'), input = get('.ep-line input'), list = get('.ep-shops');
    const retry = get('[data-retry]'), count = get('[data-count]');
    function connected() {
      if (entered) return;
      entered = remote.hidden = true;
      marks.login = performance.now();
      rfb.viewOnly = true;
      keyboard.blur();
      keyboard.value = '';
      progress(1);
      tell('관리 매장을 불러오고 있습니다…', 'busy');
    }
    const normalize = s => s.normalize('NFC').replace(/\s/g,'').toLowerCase();
    function render() {
      const q = normalize(input.value);
      const matches = [...stores.values()].filter(s => normalize(s.shop).includes(q) ||
        normalize(s.hq + s.store).includes(q));
      count.textContent = (q ? matches.length + '개 일치 · ' : '') + stores.size + '개 매장' +
        (finished ? '' : ' · 추가 조회 중');
      const pos = list.scrollTop;
      list.replaceChildren();
      for (const shop of matches.slice(0, limit)) {
        const b = document.createElement('button');
        b.className = 'btn ghost';
        b.innerHTML = '<strong>' + esc(shop.shop) + '</strong><small>' +
          esc(shop.hq) + ' / ' + esc(shop.store) + '</small>';
        b.addEventListener('click', () => select(shop));
        list.append(b);
      }
      if (matches.length > limit) {
        const b = document.createElement('button');
        b.className = 'btn ghost ep-more';
        b.textContent = '더 보기 · 남은 매장 ' + (matches.length - limit) + '곳';
        b.addEventListener('click', () => { limit += 100; render(); });
        list.append(b);
      }
      if (!matches.length) list.textContent = finished ?
        '검색 결과가 없습니다. 매장코드 6자리로도 조회할 수 있습니다.' : '다음 매장에서 찾고 있습니다…';
      list.scrollTop = pos;
    }
    function select(shop) {
      if (!current() || busy || queued) return;
      clearTimeout(timer);
      input.blur();
      const opened = performance.now();
      const choose = () => run({op:'select', target:shop}, () => {
        marks.shop = since(opened);
        target = shop;
        last = {};
        banner = '';
        product();
      }, shop.shop + ' 매장을 여는 중입니다. 30초쯤 걸릴 수 있습니다…');
      if (pending) {
        queued = choose;
        tell(shop.shop + ' 선택 중…');
      } else choose();
    }
    async function load(op, code) {
      if (!current() || pending || busy) return;
      if (Date.now() - lastInput > 600000) return stop();
      clearTimeout(timer);
      pending = true;
      retry.hidden = true;
      if (op === 'directory') {
        stores.clear();
        list.replaceChildren();
        count.textContent = '';
      }
      if (op !== 'more') {
        if (entered) tell(op === 'stores' ? '매장코드를 조회하고 있습니다…' : '매장 목록을 불러오고 있습니다…', 'busy');
      }
      let reason;
      try {
        const result = await request({op, code});
        reason = result.status;
        if (!current()) return;
        if (result.status === 'denied') return stop();
        if (result.connected || Array.isArray(result.stores)) connected();
        if (reason === 'ownership' || reason === 'agency') {
          queued = null;
          throw Error();
        }
        if (queued) return;
        if (result.waiting || result.status === 'busy') {
          timer = setTimeout(() => load(op, code), result.connected ? 700 : 1200);
          return;
        }
        if (!result.ok) throw Error();
        failures = 0;
        for (const s of result.stores) stores.set(s.hq + s.store, s);
        if (marks.login && !marks.list) marks.list = since(marks.login);
        finished = op === 'stores' || !result.more;
        picker.hidden = false;
        tell('');
        retry.hidden = !finished;
        render();
        if (!finished) timer = setTimeout(() => load('more'), 150);
      } catch {
        if (!current() || queued) return;
        finished = true;
        if (entered) {
          if (reason === 'ownership' || reason === 'agency') stores.clear();
          picker.hidden = false;
          render();
          tell(reason === 'ownership' || reason === 'agency'
            ? '대리점 소속을 확인할 수 없어 목록을 숨겼습니다. 매장코드로 다시 확인하세요.'
            : '목록을 모두 불러오지 못했습니다. 매장코드 6자리를 입력하고 검색하세요.', 'error');
        } else {
          tell('로그인 상태를 확인하고 있습니다. 완료 후 매장을 다시 불러올 수 있습니다.');
        }
        retry.hidden = false;
        if (!entered && op === 'directory' && ++failures < 6) timer = setTimeout(() => load(op), 3000);
      } finally {
        pending = false;
        if (queued && current()) {
          const next = queued;
          queued = null;
          finished = true;
          retry.hidden = false;
          render();
          next();
        }
      }
    }
    liveSearch(input, () => { list.scrollTop = 0; limit = 50; render(); });
    get('.ep-line').onsubmit = e => {
      e.preventDefault();
      input.blur();
      render();
      const code = input.value.trim();
      if (/^[0-9]{6}$/.test(code) && ![...stores.values()].some(s => s.store === code)) {
        if (pending && !queued) queued = () => load('stores', code);
        else load('stores', code);
      }
    };
    retry.onclick = () => { input.value = ''; failures = 0; load('directory'); };
    timer = setTimeout(() => load('directory'), 1200);
  }
  function product() {
    item = code = null;
    image = '';
    progress(2);
    steps.innerHTML = `<div class="ep-store"><strong>${esc(target.shop)}</strong>
      <small>${esc(target.hq)} / ${esc(target.store)}</small>
      <button type="button" class="btn small" data-leave>다른 매장</button></div>
      ${banner}
      <form data-product>
        <label class="field"><span>상품명</span><input name="product" type="text" maxlength="100"
          placeholder="예) 아이스 아메리카노" autocomplete="off" enterkeyhint="next"></label>
        <label class="field ep-price"><span>판매가</span><input name="price" type="text"
          inputmode="numeric" placeholder="0" autocomplete="off" maxlength="13" enterkeyhint="done"><b>원</b></label>
        <div class="field"><span>분류 <small data-tax></small></span>
          <div data-categories><p class="ep-hint">상품명과 판매가를 넣으면 매장 분류가 나옵니다.</p></div></div>
        <div class="ep-extra">
          <label class="ep-file">
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="상품 사진">
            <img alt="상품 사진 미리보기" hidden>
            <span><strong>＋ 사진</strong><small>선택</small></span>
          </label>
          <button type="button" class="btn small" data-remove hidden>사진 삭제</button>
          <label class="ep-switch"><input type="checkbox" name="touch"><span><strong>터치키에도 넣기</strong>
            <small>${last.group ? esc(last.group) + ' · 첫 빈칸에 자동' : '등록 후 위치 선택'}</small></span></label>
        </div>
        <button class="btn primary block" data-save>등록</button>
        <button type="button" class="btn block" data-check hidden>저장 결과만 다시 조회</button>
      </form><div data-keys hidden></div>`;
    const form = get('[data-product]'), area = get('[data-keys]');
    const file = get('[type=file]'), preview = get('.ep-file img'), remove = get('[data-remove]');
    const {product:title, price, touch} = form.elements, save = get('[data-save]'), check = get('[data-check]');
    const box = get('[data-categories]'), formatter = new Intl.NumberFormat('ko-KR');
    let ready, category = '', tax = '', photoBusy = false, note = [];
    touch.checked = last.touch !== false;
    touch.addEventListener('change', () => { last.touch = touch.checked; });

    function entry() {
      const name = title.value.trim().replace(/\s+/g, ' '), digits = price.value.replace(/,/g, '');
      if (!name || !/^[0-9]{1,10}$/.test(digits) || Number(digits) > 2147483647) return null;
      return {name, price:Number(digits)};
    }
    function label() {
      const next = entry();
      save.textContent = next ? formatter.format(next.price) + '원으로 등록' : '등록';
    }
    price.addEventListener('input', () => {
      const digits = price.value.replace(/,/g, '');
      if (/^[0-9]{1,10}$/.test(digits)) {
        const right = price.value.slice(price.selectionStart).replace(/,/g, '').length;
        price.value = formatter.format(Number(digits));
        let at = price.value.length, left = right;
        while (at && left) if (price.value[--at] !== ',') left--;
        price.setSelectionRange(at, at);
      }
      label();
    });
    title.addEventListener('input', label);
    // The keyboard's Enter moves on. Only the button registers.
    form.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || e.target.tagName !== 'INPUT') return;
      e.preventDefault();
      if (e.target === title) price.focus();
      else e.target.blur();
    });

    // The duplicate check and the unsaved row are prepared while the operator is still
    // choosing a category or photo. Nothing is saved before the button is pressed.
    function prepare() {
      const next = entry();
      if (!next || code || form.inert) return ready;
      const key = JSON.stringify(next);
      if (ready?.key === key && !ready.failed) return ready;
      const before = ready, mine = ready = {key};
      mine.done = (async () => {
        await before?.done;
        if (ready !== mine || !form.isConnected) return;
        const ask = async data => {
          for (;;) {
            const result = await request(data).catch(() => ({}));
            if (result.status !== 'busy' || !form.isConnected) return result;
            await new Promise(r => setTimeout(r, 300));
          }
        };
        item = null;
        const result = await ask({op:'draft', target, ...next});
        if (!form.isConnected) return;
        if (result.status === 'denied') return stop();
        if (!result.ok || !Array.isArray(result.categories) || !result.tax) {
          mine.failed = result.status || 'draft';
          if (ready === mine && !busy) tell(messages[mine.failed] || messages.draft, 'error');
          return;
        }
        item = next;
        if (status.dataset.state === 'error' && !busy) tell('');
        choices(result);
      })();
      return mine;
    }
    for (const field of [title, price]) field.addEventListener('change', prepare);
    // Typing a price does not blur the field on a phone. Start once typing has paused.
    let pause;
    form.addEventListener('input', () => {
      clearTimeout(pause);
      pause = setTimeout(() => { if (form.isConnected && !busy) prepare(); }, 900);
    });

    function choices(result) {
      tax = result.tax;
      get('[data-tax]').textContent = tax;
      const names = [...new Set(result.categories.filter(c => c && !c.includes('선택')))];
      category = [category, last.category].find(c => names.includes(c)) || (names.length === 1 ? names[0] : '');
      if (!names.length) {
        box.innerHTML = '<p class="ep-hint">이 매장에 상품 분류가 없습니다. 이지포스에서 분류를 먼저 만들어 주세요.</p>';
        return;
      }
      box.innerHTML = '<div class="ep-chips" role="radiogroup" aria-label="상품 분류"></div>';
      for (const c of names) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = c.replace(/^\d+\s+/, '');
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(c === category));
        b.addEventListener('click', () => {
          category = c;
          box.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === b)));
          if (status.dataset.state === 'error') tell('');
        });
        box.firstChild.append(b);
      }
    }
    if (last.category) {
      category = last.category;
      box.innerHTML = '<p class="ep-hint">' + esc(category.replace(/^\d+\s+/, '')) + ' (앞 상품과 같음)</p>';
    }

    function setImage(value) {
      image = value;
      preview.hidden = remove.hidden = !image;
      if (image) preview.src = 'data:image/jpeg;base64,' + image;
      else preview.removeAttribute('src');
      get('.ep-file strong').textContent = image ? '사진 변경' : '＋ 사진';
    }
    file.addEventListener('change', async () => {
      if (!file.files.length) return;
      photoBusy = save.disabled = file.disabled = remove.disabled = true;
      try {
        const value = await photo(file.files[0]);
        if (!form.isConnected) return;
        if (!value) throw Error();
        setImage(value);
      } catch {
        if (form.isConnected) {
          setImage('');
          tell('16MB 이하 JPG, PNG, WebP 사진을 선택하세요.', 'error');
        }
      } finally {
        file.value = '';
        photoBusy = save.disabled = file.disabled = remove.disabled = false;
      }
    });
    remove.addEventListener('click', () => setImage(''));

    click('[data-leave]', async () => {
      const dirty = !code && (image || title.value.trim());
      if (busy || dirty && !confirm('작성 중인 상품을 지우고 다른 매장을 고를까요?')) return;
      tell('매장 목록으로 돌아가고 있습니다…', 'busy');
      await ready?.done;
      if (form.isConnected) run({op:'leave'}, () => { target = null; banner = ''; progress(1); directory(); },
        '매장 목록으로 돌아가고 있습니다…');
    });

    let began, spent = 0;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy || photoBusy || form.inert || !save.isConnected || save.hidden) return;
      if (!entry()) {
        tell('상품명과 원 단위 판매가를 확인하세요.', 'error');
        return (title.value.trim() ? price : title).focus();
      }
      began = performance.now();
      const mine = prepare();
      form.inert = true;
      tell('중복 상품을 확인하고 있습니다…', 'busy');
      await mine.done;
      if (!form.isConnected) return;
      const unlock = text => { form.inert = false; if (text) tell(text, 'error'); };
      if (mine.failed) return unlock(messages[mine.failed] || messages.draft);
      if (!category) return unlock('분류를 고른 뒤 등록을 눌러 주세요.');
      // A lost response may mean a successful write. Only offer a read-only lookup.
      const result = await run({op:'save',target,item,category,tax}, null, '상품을 등록하고 있습니다…', reason => {
        // Category validation is performed before any save is attempted.
        if (reason === 'category') form.inert = false;
      });
      if (!form.isConnected) return;
      if (result?.code) return complete(result.code);
      if (form.inert) {
        form.inert = false;
        [title, price, touch, file, remove, ...box.querySelectorAll('button')].forEach(el => { el.disabled = true; });
        save.hidden = true;
        check.hidden = false;
      }
    });
    check.addEventListener('click', async () => {
      began = performance.now();
      const result = await run({op:'saved',target,item}, null, '저장 결과를 조회하고 있습니다…');
      if (form.isConnected && result?.code) await complete(result.code);
    });

    async function complete(savedCode) {
      code = savedCode;
      form.inert = true;
      // The notice of the previous product.
      get('[data-done]')?.remove();
      last.category = category;
      if (image) {
        const result = await run({op:'photo',target,item,code,photo:image}, null, '사진을 올리고 있습니다…');
        if (!form.isConnected) return;
        note.push(result ? '사진 등록' : '⚠ 사진 미확인 · 이지포스에서 확인하세요');
      }
      if (!touch.checked) return finish();
      const result = await run({op:'groups',target,item,code}, null, '터치키 분류를 불러오고 있습니다…');
      if (!form.isConnected) return;
      if (!result?.groups?.length) {
        note.push(result ? '터치키 분류 없음' : '⚠ 터치키 미등록');
        return finish();
      }
      // The operator already chose this group and saw "첫 빈칸에 자동" before pressing the button.
      if (result.groups.includes(last.group)) {
        const grid = await run({op:'grid',target,item,code,group:last.group,page:0}, null, '빈칸을 찾고 있습니다…');
        if (!form.isConnected) return;
        const free = grid ? grid.used.indexOf(false) : -1;
        if (free >= 0) return place(last.group, grid.page, free + 1);
      }
      spent = performance.now() - began;
      keys(result.groups);
    }
    async function place(group, page, position) {
      // Never retry a placement automatically after an uncertain outcome.
      area.inert = true;
      let safe = false;
      const result = await run({op:'key',target,item,code,group,page,position}, null, '터치키에 넣고 있습니다…',
        (reason, answer) => { safe = answer.safe === true; });
      if (!form.isConnected) return;
      if (!result && safe) {
        // 저장 was never pressed. Choosing again cannot place the product twice.
        const reason = status.textContent;
        const again = await run({op:'groups',target,item,code}, null, '터치키를 다시 불러오고 있습니다…');
        if (!form.isConnected) return;
        area.inert = false;
        if (again?.groups?.length) {
          keys(again.groups);
          return tell('터치키는 아직 저장되지 않았습니다. 다시 골라 주세요. ' + reason, 'error');
        }
        note.push('⚠ 터치키 미등록');
        return finish();
      }
      last.group = group;
      const where = group + ' ' + page + '쪽 ' + position + '번';
      note.push(result ? '터치키 ' + where : '⚠ 터치키 미확인 · ' + where + '을 포스에서 확인하세요');
      finish();
    }
    function finish() {
      const warn = note.some(n => n.startsWith('⚠'));
      banner = `<div class="ep-success" data-done${warn ? ' data-warn' : ''}><strong>${esc(item.name)} · ${formatter.format(item.price)}원 등록 완료</strong>
        <span>상품코드 ${esc(code)}</span>${note.map(n => '<span>' + esc(n) + '</span>').join('')}
        <small>목록 ${esc(marks.list || '-')} · 매장 열기 ${esc(marks.shop || '-')} · 등록 ${since(began - spent)}</small></div>`;
      const done = {op:'another',target,item,code};
      form.hidden = area.hidden = true;
      form.insertAdjacentHTML('beforebegin', banner + '<button class="btn primary block" data-another>다음 상품 등록</button>');
      const again = () => run(done, product, '다음 상품을 준비하고 있습니다…');
      click('[data-another]', again);
      return again();
    }

    function keys(groups) {
      progress(3);
      form.hidden = true;
      area.hidden = false;
      area.innerHTML = `<div class="ep-success"><strong>${esc(item.name)} 등록 완료</strong><span>터치키 위치만 고르면 끝납니다.</span></div>
        <h3>어느 터치키 분류에 넣을까요?</h3><div class="ep-chips" data-groups></div>
        <div data-slots hidden><div class="ep-layout"><p class="ep-hint">빈칸을 골라 바꿀 수 있습니다.</p>
          <select aria-label="페이지"></select></div><div class="ep-grid"></div>
          <button type="button" class="btn primary block" data-place></button></div>
        <button type="button" class="btn block" data-skip>터치키는 나중에</button>`;
      const grid = get('.ep-grid'), page = get('[data-slots] select'), go = get('[data-place]');
      let group, position;
      const mark = n => {
        position = n;
        go.hidden = !n;
        go.textContent = group + ' ' + page.value + '쪽 ' + n + '번에 넣기';
        grid.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === n)));
      };
      async function load(number) {
        const result = await run({op:'grid',target,item,code,group,page:number}, null, '빈칸을 찾고 있습니다…');
        if (!grid.isConnected || !result) return;
        get('[data-slots]').hidden = false;
        page.replaceChildren(...Array.from({length:result.count}, (_, i) => new Option((i + 1) + '쪽', String(i + 1))));
        page.value = String(result.page);
        grid.replaceChildren(...result.used.map((occupied, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn';
          b.textContent = occupied ? result.names?.[i] || '사용' : String(i + 1);
          b.setAttribute('aria-label', (i + 1) + (occupied ? '번 사용 중 ' + (result.names?.[i] || '') : '번 빈칸'));
          b.disabled = occupied;
          b.addEventListener('click', () => mark(i + 1));
          return b;
        }));
        mark(result.used.indexOf(false) + 1);
        if (!position) tell('빈칸이 없습니다. 다른 쪽이나 분류를 고르세요.');
      }
      for (const g of groups) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = g;
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => {
          group = g;
          get('[data-groups]').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
          load(0);
        });
        get('[data-groups]').append(b);
      }
      page.addEventListener('change', () => load(Number(page.value)));
      go.addEventListener('click', () => { if (position && !busy) { began = performance.now(); place(group, Number(page.value), position); } });
      click('[data-skip]', () => { if (!busy) { began = performance.now(); note.push('터치키 안 넣음'); finish(); } });
    }
    if (!matchMedia('(pointer: coarse)').matches) title.focus();
  }
}
