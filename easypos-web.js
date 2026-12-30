export async function openTrial(main, {sb, user, esc, liveSearch, photo, endpoint, many:batches = false}) {
  main.innerHTML = `<section class="ep-web">
    <header class="ep-top"><h2>이지포스 상품등록</h2>
      <button class="btn small" data-end hidden>연결 종료</button></header>
    <div class="ep-mode" role="group" aria-label="등록 방식"${batches ? '' : ' hidden'}>
      <button class="btn small" data-single aria-pressed="true">하나씩 등록</button>
      <button class="btn small" data-many aria-pressed="false">한꺼번에 등록</button></div>
    <ol class="ep-trail" aria-label="등록 순서">
      <li aria-current="step">로그인</li><li>매장 선택</li><li>상품·터치키</li></ol>
    <div class="card ep-work">
      <div data-batch hidden></div>
      <div data-welcome>
        <details class="ep-prep" data-prepare open>
          <summary>상품 미리 입력 <small>선택</small></summary>
          <p>로그인 후 매장과 터치키를 고르세요. 입력 내용은 이 화면에만 남습니다.</p>
          <div class="ep-fields">
            <label class="field"><span>상품명</span><input data-local-name maxlength="100" placeholder="예) 아이스 아메리카노" autocomplete="off" enterkeyhint="next"></label>
            <label class="field ep-price"><span>판매가</span><input data-local-price inputmode="numeric" placeholder="0" maxlength="13" autocomplete="off" enterkeyhint="done"><b>원</b></label>
          </div>
          <div class="ep-extra">
            <label class="ep-file"><input type="file" accept="image/jpeg,image/png,image/webp" aria-label="미리 입력할 상품 사진">
              <img alt="상품 사진 미리보기" hidden><span><strong>＋ 사진</strong></span></label>
            <button class="btn small" type="button" data-clear-photo hidden>사진 삭제</button>
          </div>
          <small data-local-note aria-live="polite"></small>
        </details>
        <div class="ep-auth">
        <h3 data-purpose>이지포스 대리점 계정으로 로그인</h3>
        <form data-login>
          <label class="field"><span>이지포스 아이디</span><input name="epid" type="text" maxlength="40"
            autocomplete="section-easypos username" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next"></label>
          <label class="field"><span>이지포스 비밀번호</span><span class="ep-secret"><input name="eppw" type="password" maxlength="20"
            autocomplete="section-easypos current-password" enterkeyhint="go">
            <button type="button" class="btn small" data-show aria-pressed="false">보기</button></span></label>
          <label class="ep-keep"><input type="checkbox" name="keep"> 아이디 기억</label>
          <button class="btn primary block" data-signin>로그인하고 매장 불러오기</button>
          <p class="ep-hint">이지포스 비밀번호는 로그인에만 쓰고 저장하지 않습니다.</p>
        </form>
        <button class="btn ghost" data-start>이지포스 화면에서 직접 로그인</button>
        <button class="btn ghost" data-back hidden>돌아가기</button>
        <small>총관리자 전용 · 한 번에 한 명씩 연결합니다. 3분간 작업하지 않으면 다음 사람에게 차례가 넘어갈 수 있습니다.</small>
        </div>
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
    // 휴대폰에서 키판까지 내려와 있어도 진행 상황과 오류를 바로 보이게 한다.
    const feedback = get('[data-feedback]');
    if (feedback) {
      feedback.textContent = text;
      feedback.dataset.state = state;
    }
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

  const prep = get('[data-prepare]'), localName = get('[data-local-name]'), localPrice = get('[data-local-price]');
  const localFile = prep.querySelector('input[type=file]'), localNote = get('[data-local-note]');
  const localPreview = prep.querySelector('img'), clearPhoto = get('[data-clear-photo]');
  const formatter = new Intl.NumberFormat('ko-KR');
  let localImage = '', preparing = false, compact = false;
  function formatPrice(price) {
    const digits = price.value.replace(/,/g, '');
    if (!/^[0-9]{1,10}$/.test(digits)) return;
    const right = price.value.slice(price.selectionStart).replace(/,/g, '').length;
    price.value = formatter.format(Number(digits));
    let at = price.value.length, left = right;
    while (at && left) if (price.value[--at] !== ',') left--;
    price.setSelectionRange(at, at);
  }
  localPrice.addEventListener('input', () => formatPrice(localPrice));
  localName.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); localPrice.focus(); }
  });
  function setLocalPhoto(value) {
    localImage = value;
    localPreview.hidden = clearPhoto.hidden = !value;
    if (value) localPreview.src = 'data:image/jpeg;base64,' + value;
    else localPreview.removeAttribute('src');
    prep.querySelector('strong').textContent = value ? '사진 변경' : '＋ 사진';
    localNote.textContent = '';
  }
  function clearLocal() {
    localName.value = localPrice.value = '';
    setLocalPhoto('');
  }
  clearPhoto.addEventListener('click', () => setLocalPhoto(''));
  localFile.addEventListener('change', async () => {
    if (!localFile.files.length) return;
    preparing = localFile.disabled = clearPhoto.disabled = true;
    localNote.textContent = '이 기기에서 사진을 준비하고 있습니다…';
    try {
      const value = await photo(localFile.files[0]);
      if (prep.isConnected && root.isConnected) setLocalPhoto(value);
    } catch {
      localNote.textContent = (localImage ? '기존 사진을 유지합니다. ' : '') + '16MB 이하 JPG, PNG, WebP 사진을 선택하세요.';
    } finally {
      localFile.value = '';
      preparing = localFile.disabled = clearPhoto.disabled = false;
    }
  });
  function canConnect() {
    if (preparing) tell('사진 준비를 마친 뒤 로그인해 주세요.', 'busy');
    if (busy || preparing) return false;
    if (!many && localPrice.value && (!/^[0-9]{1,10}$/.test(localPrice.value.replace(/,/g, '')) ||
        Number(localPrice.value.replace(/,/g, '')) > 2147483647)) {
      prep.open = true;
      tell('원 단위 판매가를 확인하세요.', 'error');
      localPrice.focus();
      return false;
    }
    return true;
  }

  async function token() {
    const {data:{session:s}} = await sb.auth.getSession();
    if (s?.user.id !== user) throw Error();
    return 'Bearer ' + s.access_token;
  }
  async function request(data, key = session) {
    const res = await fetch(endpoint + '/action',{credentials:'omit', referrerPolicy:'no-referrer',method:'POST', redirect:'error', cache:'no-store',
      headers:{'Content-Type':'application/json','X-Partner-Session':await token(),'X-Trial':key || ''},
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
    if (busy || !session || !socket) return;
    const ws = socket, idle = Math.round((Date.now() - lastInput) / 1000);
    if (idle > 600) return stop();
    request({op:'active', idle}).then(r => { if (socket === ws && r.status === 'denied') stop(); })
      .catch(() => { if (socket === ws) stop(); });
  }
  function cancelWait(queue) {
    if (!queue) return;
    queue.wake?.();
    clearTimeout(queue.expiry);
    if (queue.queued) request({op:'cancel_wait', attempt:queue.attempt}, '').catch(() => {});
  }
  function stop(text) {
    cancelWait(waiting);
    cancelWait(reservation);
    reservation = null;
    end.textContent = '연결 종료';
    if (session && !socket && !many) request({op:'close'}, session).catch(() => {});
    if (!root.isConnected || entered || many) clearLocal();
    else if (localName.value || localImage || localPrice.value) prep.open = true;
    prep.inert = compact = false;
    if (root.isConnected) welcome.prepend(prep);
    facts.clear();
    clearInterval(heartbeat);
    socket?.close();
    socket = rfb = session = target = item = code = null;
    image = banner = '';
    opening = waiting = null;
    entered = false;
    secret.value = '';
    secret.type = 'password';
    get('[data-show]').textContent = '보기';
    get('[data-show]').setAttribute('aria-pressed', 'false');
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
    tell(text ?? '연결이 종료됐습니다. 처리 중이던 상품은 등록 여부를 확인한 뒤 다시 시도하세요.');
    settle(false);
  }
  // Batch mode shows the same login only when a connection is really needed, then runs one task with it.
  const batch = get('[data-batch]'), purpose = get('[data-purpose]'), back = get('[data-back]'), signin = get('[data-signin]');
  let many = false, task, finish;
  function settle(ok) {
    const resolve = finish;
    task = finish = null;
    if (!many) return;
    welcome.hidden = true;
    batch.hidden = false;
    resolve?.(ok);
  }
  function signIn(text, work) {
    task = work;
    purpose.textContent = text;
    batch.hidden = true;
    welcome.hidden = back.hidden = false;
    tell('');
    root.scrollIntoView({block:'start'});
    (account.value ? secret : account).focus({preventScroll:true});
    return new Promise(resolve => { finish = resolve; });
  }
  async function perform() {
    const id = session, work = task, current = () => session === id && root.isConnected && task === work;
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    try {
      for (let failures = 0;;) {
        const result = await request({op:entered && failures < 0 ? 'more' : 'directory'}).catch(() => ({}));
        if (!current()) return;
        if (result.status === 'denied') return stop(messages.denied);
        if (result.connected && !entered) {
          entered = remote.hidden = true;
          if (rfb) rfb.viewOnly = true;
          keyboard.blur();
          tell('관리 매장을 확인하고 있습니다…', 'busy');
        }
        if (result.ok && result.stores) {
          if (!result.more) break;
          failures = -1;      // Only a page that must be scrolled answers in parts.
        } else if (!result.waiting && result.status !== 'busy') {
          if (['ownership', 'agency'].includes(result.status) || Math.abs(++failures) > 5) throw Error('관리 매장을 확인하지 못했습니다. 잠시 후 다시 시도하세요.');
        }
        await wait(result.stores ? 150 : 1000);
        if (!current()) return;
      }
      const kept = await work();
      if (!current()) return;
      // A running batch no longer needs this page. Keep the key only to be able to stop it.
      const key = session;
      settle(true);
      stop('');
      if (kept) session = key;
    } catch (e) {
      if (current()) stop(e.message || '작업을 마치지 못했습니다. 잠시 후 다시 시도하세요.');
      status.dataset.state = 'error';
    }
  }
  async function mode(next) {
    if (busy || preparing || many === next) return;
    if ((socket || steps.childElementCount) && !confirm('지금 연결을 종료하고 바꿀까요? 저장 전 입력은 사라집니다.')) return;
    many = false;
    stop('');
    many = next;
    prep.hidden = many;
    if (many) clearLocal();
    get('[data-single]').setAttribute('aria-pressed', String(!many));
    get('[data-many]').setAttribute('aria-pressed', String(many));
    get('.ep-trail').hidden = many;
    back.hidden = true;
    purpose.textContent = '이지포스 대리점 계정으로 로그인';
    signin.textContent = many ? '로그인하고 진행' : '로그인하고 매장 불러오기';
    welcome.hidden = many;
    batch.hidden = !many;
    if (many) {
      const {openBatch} = await import('./easypos-batch.js?v=c3ae9c2');
      if (many && root.isConnected) openBatch(batch, {sb, user, esc, liveSearch, photo, request, signIn, tell});
    } else batch.replaceChildren();
  }
  const observer = new MutationObserver(() => {
    if (!root.isConnected) { observer.disconnect(); stop(); }
  });
  observer.observe(document.body, {subtree:true,childList:true});
  const facts = new Map();
  const messages = {
    denied:'총관리자 권한과 로그인 유효 시간을 확인하세요.',
    other_window:'다른 창에서 순서를 기다리고 있습니다. 그 창에서 계속하거나 대기를 취소하세요.',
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
    keymenu:'이지포스 터치키 메뉴를 열지 못했습니다.',
    group:'이 터치키 분류를 매장에서 찾지 못했습니다.',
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
  click('[data-single]', () => mode(false));
  click('[data-many]', () => mode(true));
  click('[data-back]', () => { if (!busy) stop(''); });
  click('[data-end]', () => {
    if (waiting || reservation) stop('대기를 종료했습니다. 미리 입력한 상품은 이 화면에 남아 있습니다.');
    else if (confirm('이지포스 연결을 종료할까요? 저장 전 입력은 사라집니다.')) stop();
  });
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
  // Ordinary logins only need an authenticated control socket. Load the remote
  // viewer on explicit request or if an earlier server returns a display.
  let viewer, reservation;
  const loadViewer = () => viewer ||= import('./vendor/novnc/bundle-v1/rfb.js')
    .catch(() => import('./vendor/novnc/core/rfb.js'));
  function connect(queue, automatic) {
    if (opening) return opening;
    const mine = opening = (async () => {
      const result = await request({op:'start', attempt:queue.attempt, adaptive:true, compact:automatic && !many,
        reserve:!!queue.needsPassword});
      if (opening !== mine || !root.isConnected) {
        if (result.session) request({op:'close'}, result.session).catch(() => {});
        else if (result.retry) cancelWait({...queue, queued:true});
        throw Error();
      }
      if (!result.ok) throw Object.assign(Error(result.status), {retry:result.retry});
      queue.queued = false;
      session = result.session;
      compact = result.compact === true;
      const RFB = compact ? null : (await loadViewer()).default;
      const bearer = await token();
      if (opening !== mine || !root.isConnected) throw Error();
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(endpoint.replace(/^https:/, 'wss:') + '/screen');
        socket = ws;
        const deadline = setTimeout(() => { reject(Error()); ws.close(); }, 20000);
        function ready() {
          clearTimeout(deadline);
          if (socket !== ws) return;
          end.hidden = false;
          lastInput = Date.now();
          heartbeat = setInterval(beat, 60000);
          resolve();
        }
        ws.addEventListener('close', e => {
          clearTimeout(deadline);
          reject(Error());
          if (ws !== socket) return;
          stop();
          if (e.code === 4001) tell('3분 넘게 쓰지 않아 기다리던 다른 곳에 자리를 넘겼습니다. 마지막 상품의 등록 여부를 확인하세요.');
        });
        ws.addEventListener('open', () => {
          if (socket !== ws) return;
          ws.send(JSON.stringify({session, token:bearer}));
          if (compact) {
            ws.addEventListener('message', event => {
              try {
                if (JSON.parse(event.data).ready === true) return ready();
              } catch {}
              ws.close();
            }, {once:true});
          } else {
            rfb = new RFB(display, ws);
            rfb.scaleViewport = true;
            rfb.addEventListener('connect', ready);
          }
        });
      });
    })();
    mine.catch(() => { if (opening === mine) opening = null; });
    return mine;
  }
  async function opened(message, automatic = false) {
    const attempt = reservation?.attempt || Array.from(crypto.getRandomValues(new Uint8Array(16)),
      b => b.toString(16).padStart(2, '0')).join('');
    clearTimeout(reservation?.expiry);
    const mine = waiting = {attempt, queued:!!reservation}, started = Date.now();
    reservation = null;
    prep.inert = true;
    get('[data-receipt]')?.remove();
    let retryMs = 4000, erase;
    function clearSecret() {
      if (!automatic || waiting !== mine || !mine.queued) return;
      secret.value = '';
      mine.needsPassword = true;
      tell('순서를 기다리고 있습니다. 비밀번호를 지웠습니다. 차례가 되면 다시 입력해 주세요.', 'busy');
    }
    try {
      while (true) {
        try {
          clearTimeout(erase);
          if (mine.queued && !mine.needsPassword && Date.now() - started >= 120000) clearSecret();
          await connect(mine, automatic);
          return true;
        } catch (e) {
          if (waiting !== mine || !root.isConnected) return false;
          if (e.message === 'ready' && mine.needsPassword) {
            reservation = mine;
            reservation.expiry = setTimeout(() => {
              if (reservation !== mine) return;
              reservation = null;
              end.hidden = true;
              tell('대기 시간이 끝났습니다. 로그인하면 다시 순서를 받습니다.');
            }, 40000);
            tell('차례가 왔습니다. 40초 안에 비밀번호를 다시 입력하고 로그인해 주세요. 시간이 지나면 다시 줄을 섭니다.');
            return false;
          }
          const elapsed = Date.now() - started;
          if (e.message !== 'full' || elapsed > (e.retry ? 43200000 : 600000)) throw e;
          if (e.retry && !mine.queued) {
            if (automatic) signin.textContent = '순서 대기 중…';
            prep.open = false;
            secret.type = 'password';
            get('[data-show]').textContent = '보기';
            get('[data-show]').setAttribute('aria-pressed','false');
          }
          mine.queued = !!e.retry;
          if (mine.queued && automatic && !mine.needsPassword) {
            erase = setTimeout(clearSecret, Math.max(0, 120000 - elapsed));
          }
          end.hidden = false;
          end.textContent = '대기 취소';
          tell('순서를 기다리고 있습니다. ' + (mine.needsPassword ?
            '비밀번호를 지웠습니다. 차례가 되면 다시 입력해 주세요.' : '이 화면을 열어 두면 자동으로 연결합니다.'), 'busy');
          const delayMs = e.retry ? Math.min(180000, Math.max(1000, e.retry * 1000)) : retryMs;
          await new Promise(resolve => {
            const timer = setTimeout(resolve, delayMs + Math.random() * Math.max(500, delayMs * .15));
            mine.wake = () => { clearTimeout(timer); resolve(); };
          });
          retryMs = Math.min(7500, retryMs + 1500);
          if (waiting !== mine || !root.isConnected) return false;
        }
      }
    } catch (e) {
      cancelWait(mine);
      if (session) stop();
      end.hidden = true;
      if (root.isConnected) tell(messages[e.message] || '이지포스에 연결하지 못했습니다. 잠시 후 다시 시도하세요.', 'error');
      return false;
    } finally {
      clearTimeout(erase);
      if (waiting === mine) {
        waiting = null;
        prep.inert = false;
        if (session) {
          end.textContent = '연결 종료';
          tell(message, 'busy');
        }
      }
    }
  }
  function official(text) {
    welcome.hidden = true;
    remote.hidden = false;
    if (task) perform();
    else directory();
    tell(text);
  }
  start.addEventListener('click', async () => {
    if (!canConnect()) return;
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
    if (!canConnect()) return;
    const id = account.value.trim();
    if (!id || !secret.value) {
      tell('이지포스 아이디와 비밀번호를 입력하세요.', 'error');
      return (id ? secret : account).focus();
    }
    const send = async force => {
      try { return await request({op:'login', id, pw:secret.value, force}); } catch { return {}; }
    };
    busy = start.disabled = login.inert = true;
    const caption = signin.textContent;
    signin.textContent = '연결 중…';
    tell('이지포스에 로그인하고 있습니다…', 'busy');
    let result;
    if (await opened('이지포스에 로그인하고 있습니다…', true)) {
      signin.textContent = '로그인 중…';
      const active = session;
      result = await send(false);
      if (result.status === 'session' && session === active
          && confirm((result.detail || messages.session) + '\n\n계속 로그인할까요?')) result = await send(true);
      if (session !== active || !root.isConnected) result = null;
    }
    signin.textContent = caption;
    secret.value = '';
    secret.type = 'password';
    busy = start.disabled = login.inert = false;
    if (!result) {
      if (reservation) secret.focus();
      return;
    }
    if (result.ok) {
      try {
        if (login.elements.keep.checked) localStorage.setItem(remembered, id);
        else localStorage.removeItem(remembered);
      } catch {}
      welcome.hidden = true;
      if (task) perform();
      else directory();
      tell('로그인했습니다. 관리 매장을 불러오고 있습니다…', 'busy');
    } else if (result.status === 'denied') stop();
    else if (result.status === 'challenge' && compact) {
      stop('추가 확인이 필요합니다. 아래 ‘이지포스 화면에서 직접 로그인’을 눌러 계속해 주세요. 비밀번호는 자동으로 다시 보내지 않습니다.');
      start.focus();
    } else if (result.status === 'challenge') official(messages.challenge + (result.detail ? ' (' + result.detail + ')' : ''));
    else {
      if (compact) stop('');
      tell((messages[result.status] || messages.login) + (result.detail ? ' (' + result.detail + ')' : ''), 'error');
      secret.focus();
    }
  });
  function directory() {
    prep.remove();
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
      if (rfb) rfb.viewOnly = true;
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
        // 서버가 원격 입력을 닫은 직후에만 실제 목록 조회를 바로 이어 간다.
        const switched = !entered && result.ok && result.connected && result.waiting && reason !== 'busy';
        if (result.connected || Array.isArray(result.stores)) connected();
        if (reason === 'ownership' || reason === 'agency') {
          queued = null;
          throw Error();
        }
        if (queued) return;
        if (result.waiting || result.status === 'busy') {
          timer = setTimeout(() => load(op, code), switched ? 0 : result.connected ? 700 : 1200);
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
    // 매장을 나올 때는 run()의 잠금이 풀린 다음에 시작한다. 직접 로그인 중에는 기존 간격을 유지한다.
    timer = setTimeout(() => load('directory'), remote.hidden ? 0 : 1200);
  }
  // Requests to EasyPOS run one after another, also while the operator is typing.
  let line = Promise.resolve();
  function quiet(data) {
    const id = session, job = line.then(async () => {
      for (;;) {
        if (session !== id || !root.isConnected) return {};
        const result = await request(data).catch(() => ({}));
        if (result.status !== 'busy') return result;
        await new Promise(r => setTimeout(r, 300));
      }
    });
    line = job.catch(() => {});
    return job;
  }
  const why = result => (messages[result.status] || '이지포스 화면에서 확인하지 못했습니다.') + (result.detail ? ' (' + result.detail + ')' : '');
  function product() {
    item = code = null;
    image = '';
    progress(2);
    steps.innerHTML = `<div class="ep-store"><strong>${esc(target.shop)}</strong>
      <small>${esc(target.hq)} / ${esc(target.store)}</small>
      <button type="button" class="btn small" data-leave>다른 매장</button></div>
      ${banner}
      <form data-product>
        <div class="ep-details">
        <label class="field"><span>상품명</span><input name="product" type="text" maxlength="100"
          placeholder="예) 아이스 아메리카노" autocomplete="off" enterkeyhint="next"></label>
        <label class="field ep-price"><span>판매가</span><input name="price" type="text"
          inputmode="numeric" placeholder="0" autocomplete="off" maxlength="13" enterkeyhint="done"><b>원</b></label>
        <div class="field"><span>분류 <small data-tax></small></span><div data-categories></div></div>
        <div class="field"><span>사진 <small>선택</small></span><div class="ep-extra">
          <label class="ep-file">
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="상품 사진">
            <img alt="상품 사진 미리보기" hidden><span><strong>＋ 사진</strong></span>
          </label>
          <button type="button" class="btn small" data-remove hidden>사진 삭제</button></div>
          <small data-photo-note></small></div>
        </div>
        <div class="field ep-position"><span>터치키 위치 <small>선택</small></span><div data-touch></div>
          <div data-board hidden><div class="ep-board-head"><p class="ep-hint" data-spot></p>
            <select aria-label="터치키 페이지"></select></div><div class="ep-grid"></div></div></div>
        <div class="ep-review" data-review hidden><strong></strong><span></span></div>
        <label class="ep-keep" ${compact ? '' : 'hidden'}><input type="checkbox" data-continue> 등록 후 같은 매장에 계속 등록</label>
        <div data-feedback aria-hidden="true"></div>
        <button class="btn primary block" data-save>등록</button>
        <button type="button" class="btn block" data-check hidden>저장 결과만 다시 조회</button>
      </form><div data-keys hidden></div>`;
    const form = get('[data-product]'), area = get('[data-keys]');
    form.querySelector('[data-continue]').checked = !!last.continuous;
    const file = get('[type=file]'), preview = get('.ep-file img'), remove = get('[data-remove]');
    const {product:title, price} = form.elements, save = get('[data-save]'), check = get('[data-check]');
    const box = get('[data-categories]'), touch = get('[data-touch]'), board = get('[data-board]');
    const review = get('[data-review]'), photoNote = get('[data-photo-note]');
    // Read once per store, then kept for the following products.
    const shop = facts.get(target) || facts.set(target, {boards:new Map()}).get(target);
    let category = '', tax = '', photoBusy = false, keysPending = false, note = [];
    let group = last.group ?? '', page = 0, position = 0, look = 0;

    const waitText = text => '<p class="ep-hint" data-wait>' + text + '</p>';
    function failed(host, text, result, again) {
      host.innerHTML = '<div class="ep-problem"><strong>' + esc(text) + '</strong><span>' + esc(why(result)) +
        '</span><button type="button" class="btn small">다시 불러오기</button></div>';
      host.querySelector('button').addEventListener('click', again);
    }
    async function loadCategories() {
      if (!shop.categories) {
        box.innerHTML = waitText('매장 분류를 불러오고 있습니다…');
        const result = await quiet({op:'choices', target});
        if (!form.isConnected) return;
        if (result.status === 'denied') return stop();
        if (!result.ok || !result.categories?.length) {
          return failed(box, '분류를 불러오지 못했습니다', result.ok ? {detail:'매장에 분류가 없거나 목록을 읽지 못했습니다'} : result, loadCategories);
        }
        Object.assign(shop, {categories:result.categories, tax:result.tax});
      }
      tax = shop.tax;
      get('[data-tax]').textContent = tax || '';
      const names = shop.categories;
      category = [category, last.category].find(c => names.includes(c)) || (names.length === 1 ? names[0] : '');
      chips(box, names.map(c => [c, c.replace(/^\d+\s+/, '')]), category, c => { category = c; label(); }, '상품 분류');
      label();
    }
    function chips(host, names, chosen, pick, label) {
      host.innerHTML = '<div class="ep-chips" role="radiogroup"></div>';
      host.firstChild.setAttribute('aria-label', label);
      for (const [value, text] of names) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = text;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(value === chosen));
        b.addEventListener('click', () => {
          host.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === b)));
          if (status.dataset.state === 'error') tell('');
          pick(value);
        });
        host.firstChild.append(b);
      }
    }
    async function loadKeys() {
      if (!shop.groups) {
        keysPending = true;
        label();
        touch.innerHTML = waitText('터치키판을 불러오고 있습니다…');
        const result = await quiet({op:'keys', target});
        if (!form.isConnected) return;
        if (result.status === 'denied') return stop();
        keysPending = false;
        if (!result.ok || !result.groups?.length) {
          group = '';
          label();
          return failed(touch, '터치키판을 불러오지 못했습니다. 상품만 먼저 등록할 수 있습니다', result, loadKeys);
        }
        shop.groups = result.groups;
      }
      if (group === '' && last.group === undefined || group && !shop.groups.includes(group)) group = shop.groups[0];
      chips(touch, [...shop.groups.map(g => [g, g]), ['', '안 넣기']], group, g => { group = last.group = g; showBoard(0); }, '터치키 분류');
      showBoard(0);
    }
    const spot = () => {
      get('[data-spot]').textContent = position ? group + ' ' + page + '쪽 ' + position + '번에 넣습니다.' : '빈칸이 없습니다. 다른 쪽을 고르세요.';
      label();
      board.querySelectorAll('.ep-grid button').forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === position)));
    };
    async function showBoard(number) {
      const mine = ++look, wanted = group, grid = get('.ep-grid'), pages = get('[data-board] select');
      position = page = 0;
      board.hidden = !wanted;
      keysPending = !!wanted;
      label();
      if (!wanted) return;
      const key = n => wanted + '/' + n;
      let result = shop.boards.get(key(number));
      if (!result) {
        grid.replaceChildren();
        pages.hidden = true;
        get('[data-spot]').textContent = '빈칸을 보고 있습니다…';
        result = await quiet({op:'board', target, group:wanted, page:number});
        if (!form.isConnected || mine !== look) return;
        if (result.status === 'denied') return stop();
        if (!result.ok) {
          keysPending = false;
          label();
          get('[data-spot]').textContent = '이 분류의 터치키판을 읽지 못했습니다. ' + why(result) + ' 다른 분류를 고르거나 안 넣기를 누르세요.';
          return;
        }
        shop.boards.set(key(number), result);
        shop.boards.set(key(result.page), result);
      }
      keysPending = false;
      page = result.page;
      position = result.used.indexOf(false) + 1;
      pages.hidden = false;
      pages.replaceChildren(...Array.from({length:result.count}, (_, i) => new Option((i + 1) + '쪽', String(i + 1))));
      pages.value = String(page);
      pages.onchange = () => showBoard(Number(pages.value));
      grid.replaceChildren(...result.used.map((occupied, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = occupied ? result.names?.[i] || '사용' : String(i + 1);
        b.setAttribute('aria-label', (i + 1) + (occupied ? '번 사용 중 ' + (result.names?.[i] || '') : '번 빈칸'));
        b.disabled = occupied;
        b.addEventListener('click', () => { position = i + 1; spot(); });
        return b;
      }));
      spot();
    }
    loadCategories();
    loadKeys();

    function entry() {
      const name = title.value.trim().replace(/\s+/g, ' '), digits = price.value.replace(/,/g, '');
      if (!name || !/^[0-9]{1,10}$/.test(digits) || Number(digits) > 2147483647) return null;
      return {name, price:Number(digits)};
    }
    function label() {
      const next = entry();
      save.disabled = photoBusy || keysPending;
      review.hidden = !next;
      if (next) {
        const keyInfo = keysPending ? '터치키 조회 중' : !group ? '터치키 없음' :
          position ? '터치키 ' + group + ' ' + page + '쪽 ' + position + '번' : '터치키 위치 선택 필요';
        review.querySelector('strong').textContent = target.shop + ' (' + target.store + ') · ' + next.name;
        review.querySelector('span').textContent = [category || '분류 선택 필요', tax,
          photoBusy ? '사진 준비 중' : image ? '사진 포함' : '사진 없음', keyInfo].filter(Boolean).join(' · ');
      }
      save.textContent = photoBusy ? '사진 준비 중…' : keysPending ? '터치키 조회 중…' : next ?
        formatter.format(next.price) + '원으로 등록' + (group && position ? ' · 터치키 ' + page + '쪽 ' + position + '번' :
          !group ? ' · 터치키 없이' : '') : '등록';
    }
    price.addEventListener('input', () => {
      formatPrice(price);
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

    function setImage(value) {
      image = value;
      preview.hidden = remove.hidden = !image;
      if (image) preview.src = 'data:image/jpeg;base64,' + image;
      else preview.removeAttribute('src');
      get('.ep-file strong').textContent = image ? '사진 변경' : '＋ 사진';
    }
    // A single local draft moves only to the first selected shop, never the next one.
    if (localImage || localName.value || localPrice.value) {
      title.value = localName.value;
      price.value = localPrice.value;
      setImage(localImage);
      clearLocal();
      label();
    }
    file.addEventListener('change', async () => {
      if (!file.files.length) return;
      photoBusy = file.disabled = remove.disabled = true;
      photoNote.textContent = '사진을 준비하고 있습니다…';
      label();
      try {
        const value = await photo(file.files[0]);
        if (!form.isConnected) return;
        if (!value) throw Error();
        setImage(value);
        photoNote.textContent = '';
      } catch {
        if (form.isConnected) {
          photoNote.textContent = (image ? '이전 사진을 유지합니다. ' : '사진을 불러오지 못했습니다. ') +
            '16MB 이하 JPG, PNG, WebP 사진을 선택하세요.';
        }
      } finally {
        file.value = '';
        photoBusy = file.disabled = remove.disabled = false;
        if (form.isConnected) label();
      }
    });
    remove.addEventListener('click', () => { setImage(''); photoNote.textContent = ''; label(); });

    click('[data-leave]', async () => {
      const dirty = !code && (image || title.value.trim());
      if (busy || dirty && !confirm('작성 중인 상품을 지우고 다른 매장을 고를까요?')) return;
      tell('매장 목록으로 돌아가고 있습니다…', 'busy');
      await line;
      if (form.isConnected) run({op:'leave'}, () => { target = null; banner = ''; progress(1); directory(); },
        '매장 목록으로 돌아가고 있습니다…');
    });

    let began, spent = 0;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy || photoBusy || keysPending || form.inert || !save.isConnected || save.hidden) return;
      if (!entry()) {
        tell('상품명과 원 단위 판매가를 확인하세요.', 'error');
        return (title.value.trim() ? price : title).focus();
      }
      if (!category || group && !position) {
        const focus = category ? touch : box;
        tell(category ? '터치키 빈칸을 고르거나 안 넣기를 눌러 주세요.' : shop.categories ?
          '분류를 골라 주세요.' : '분류를 먼저 불러와야 등록할 수 있습니다. 분류 칸의 안내를 확인하세요.', 'error');
        focus.scrollIntoView({block:'center'});
        return focus.querySelector('button')?.focus({preventScroll:true});
      }
      began = performance.now();
      form.inert = true;
      save.textContent = '상품 확인 중…';
      const unlock = text => { form.inert = false; label(); if (text) tell(text, 'error'); };
      tell('이지포스 조회를 마치고 있습니다…', 'busy');
      await line;
      if (!form.isConnected) return;
      const next = entry();
      tell('같은 이름의 상품이 있는지 확인하고 있습니다…', 'busy');
      item = null;
      const ready = await quiet({op:'draft', target, ...next});
      if (!form.isConnected) return;
      if (ready.status === 'denied') return stop();
      if (!ready.ok) return unlock((messages[ready.status] || messages.draft) + (ready.detail ? ' (' + ready.detail + ')' : ''));
      if (!ready.tax) return unlock('과세 설정을 확인하지 못했습니다. 저장하지 않았습니다.');
      if (tax !== ready.tax) {
        get('[data-tax]').textContent = shop.tax = tax = ready.tax;
        label();
        return unlock('과세 설정이 바뀌었습니다. 변경된 내용을 확인한 뒤 등록하세요.');
      }
      item = next;
      save.textContent = '상품 등록 중…';
      // A lost response may mean a successful write. Only offer a read-only lookup.
      const result = await run({op:'save',target,item,category,tax}, null, '상품을 등록하고 있습니다…', reason => {
        // Category validation is performed before any save is attempted.
        if (reason === 'category') unlock();
      });
      if (!form.isConnected) return;
      if (result?.code) return complete(result.code);
      if (form.inert) {
        form.inert = false;
        [title, price, file, remove, ...form.querySelectorAll('.field button, select')].forEach(el => { el.disabled = true; });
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
      if (!group) {
        note.push('터치키 안 넣음');
        return finish();
      }
      const result = await run({op:'groups',target,item,code}, null, '터치키 분류를 불러오고 있습니다…');
      if (!form.isConnected) return;
      if (!result?.groups?.length) {
        note.push(result ? '터치키 분류 없음' : '⚠ 터치키 미등록');
        return finish();
      }
      // Only the key the operator saw and chose. If it was taken meanwhile, ask again.
      if (result.groups.includes(group)) {
        const grid = await run({op:'grid',target,item,code,group,page}, null, '고른 칸이 비어 있는지 확인하고 있습니다…');
        if (!form.isConnected) return;
        if (grid?.used[position - 1] === false) return place(group, page, position);
        shop.boards.clear();
        if (grid) tell('고른 칸에 다른 상품이 들어왔습니다. 다른 칸을 골라 주세요.', 'error');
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
      // Remember the filled key, so the board is ready at once for the next product.
      const seen = shop.boards.get(group + '/' + page);
      if (result && seen) {
        seen.used[position - 1] = true;
        (seen.names ||= [])[position - 1] = item.name;
        if (!seen.used.includes(false)) shop.boards.delete(group + '/0');
      } else shop.boards.clear();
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
      last.continuous = form.querySelector('[data-continue]').checked;
      if (compact && !last.continuous) {
        const receipt = banner;
        stop('');
        const closed = warn ? '연결을 종료했습니다. 미확인 항목은 이지포스에서 확인하세요.' : '등록을 마쳐 연결을 종료했습니다.';
        welcome.insertAdjacentHTML('beforebegin', '<div data-receipt>' + receipt + '<small>' + closed + '</small></div>');
        return;
      }
      const done = {op:'another',target,item,code};
      form.hidden = area.hidden = true;
      form.insertAdjacentHTML('beforebegin', banner + '<button class="btn primary block" data-another>다음 상품 등록</button>');
      const again = () => run(done, product, '다음 상품을 준비하고 있습니다…');
      click('[data-another]', again);
      return again();
    }

    function keys(groups) {
      progress(2);
      form.hidden = true;
      area.hidden = false;
      area.innerHTML = `<div class="ep-success"><strong>${esc(item.name)} 등록 완료</strong><span>터치키 위치만 고르면 끝납니다.</span></div>
        <h3>어느 터치키 분류에 넣을까요?</h3><div class="ep-chips" data-groups></div>
        <div data-slots hidden><div class="ep-layout"><p class="ep-hint">빈칸을 골라 바꿀 수 있습니다.</p>
          <select aria-label="페이지"></select></div><div class="ep-grid"></div>
          <button type="button" class="btn primary block" data-place></button></div>
        <button type="button" class="btn block" data-skip>터치키는 나중에</button>`;
      const grid = area.querySelector('.ep-grid'), page = get('[data-slots] select'), go = get('[data-place]');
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
