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
        <h3>대리점 계정으로 시작하세요</h3>
        <p>로그인하면 관리 매장을 불러옵니다. 매장을 선택하고 상품명, 가격, 사진을 입력하세요.</p>
        <button class="btn primary block" data-start>이지포스 로그인 시작</button>
        <small>총관리자 전용 · 10분간 활동이 없거나 연결 후 30분이 지나면 종료됩니다.</small>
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
  let heartbeat, lastInput = Date.now(), session, socket, rfb, busy = false, target, item, code, image = '';
  const welcome = get('[data-welcome]');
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
    root.addEventListener(type, () => { lastInput = Date.now(); }, true);
  }
  function stop() {
    clearInterval(heartbeat);
    socket?.close();
    socket = rfb = session = target = item = code = null;
    image = '';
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
    busy:'다른 작업이 진행 중입니다. 잠시 후 다시 시도하세요.',
    category:'상품 분류 또는 과세 설정을 확인하지 못했습니다. 분류를 다시 선택하세요.',
    duplicate:'이미 요청한 작업입니다. 중복 등록을 막기 위해 중단했습니다.',
    item:'같은 상품이 있거나 입력 정보를 확인하지 못했습니다. 상품명과 판매가를 확인하세요.',
    select:'매장을 열지 못했습니다. 매장 목록을 새로 불러와 주세요.',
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
        else if (rejected) rejected(result.status);
        tell(messages[result.status] || error, 'error');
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
  start.addEventListener('click', () => run({op:'start'}, async result => {
    session = result.session;
    const bearer = await token();
    if (session !== result.session || !root.isConnected) return;
    const ws = new WebSocket(endpoint.replace(/^https:/, 'wss:') + '/screen');
    socket = ws;
    ws.addEventListener('close', () => { if (ws === socket) stop(); });
    ws.addEventListener('open', () => {
      if (socket !== ws) return;
      ws.send(JSON.stringify({session,token:bearer}));
      rfb = new RFB(display, ws);
      rfb.scaleViewport = true;
      rfb.addEventListener('connect', () => {
        if (socket !== ws) return;
        tell('대리점 계정으로 로그인하면 관리 매장을 자동으로 불러옵니다.');
        lastInput = Date.now();
        heartbeat = setInterval(() => {
          if (busy || !session) return;
          if (Date.now() - lastInput > 600000) return stop();
          request({op:'active'}).then(r => { if (socket === ws && r.status === 'denied') stop(); }).catch(() => { if (socket === ws) stop(); });
        }, 60000);
        directory();
      });
    });
    welcome.hidden = true;
    end.hidden = remote.hidden = false;
    tell('로그인 화면을 연결하고 있습니다…', 'busy');
  }, '로그인을 준비하고 있습니다…'));
  function directory() {
    const id = session;
    const stores = new Map();
    let pending, queued, finished = false, timer, failures = 0;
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
      if (remote.hidden) return;
      remote.hidden = true;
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
      count.textContent = (q ? matches.length + '개 일치 · ' : '') + stores.size + '개 매장 불러옴' +
        (finished ? '' : ' · 추가 조회 중');
      const pos = list.scrollTop;
      list.replaceChildren();
      for (const shop of matches) {
        const b = document.createElement('button');
        b.className = 'btn ghost';
        b.innerHTML = '<strong>' + esc(shop.shop) + '</strong><small>' +
          esc(shop.hq) + ' / ' + esc(shop.store) + '</small>';
        b.addEventListener('click', () => select(shop));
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
      const choose = () => run({op:'select', target:shop}, () => {
        target = shop;
        product();
      }, shop.shop + '의 상품 정보를 확인하고 있습니다…');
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
      if (op !== 'more') {
        stores.clear();
        list.replaceChildren();
        count.textContent = '';
        if (!picker.hidden) tell(op === 'stores' ? '매장코드를 조회하고 있습니다…' : '매장 목록을 불러오고 있습니다…', 'busy');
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
        retry.textContent = op === 'stores' ? '관리 매장 전체 보기' : '매장 다시 불러오기';
        for (const s of result.stores) stores.set(s.hq + s.store, s);
        finished = !result.more;
        picker.hidden = false;
        tell('');
        retry.hidden = !finished;
        render();
        if (!finished) timer = setTimeout(() => load('more'), 150);
      } catch {
        if (!current() || queued) return;
        finished = true;
        if (remote.hidden) {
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
        if (!remote.hidden && op === 'directory' && ++failures < 6) timer = setTimeout(() => load(op), 3000);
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
    liveSearch(input, () => { list.scrollTop = 0; render(); });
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
      <small>${esc(target.hq)} / ${esc(target.store)}</small></div>
      <form data-product>
        <h3>새 상품 정보</h3>
        <div class="ep-fields">
          <div>
            <label class="field"><span>상품명</span><input name="product" type="text" maxlength="100"
              placeholder="예) 아이스 아메리카노" autocomplete="off" required></label>
            <label class="field ep-price"><span>판매가</span><input name="price" type="text"
              inputmode="numeric" placeholder="0" autocomplete="off" maxlength="13" required><b>원</b></label>
          </div>
          <div>
            <label class="ep-file">
              <input type="file" accept="image/jpeg,image/png,image/webp">
              <img alt="상품 사진 미리보기" hidden>
              <span><strong>＋ 사진 추가</strong><small>선택 · JPG, PNG, WebP</small></span>
            </label>
            <button type="button" class="btn small" data-remove hidden>사진 삭제</button>
          </div>
        </div>
        <button class="btn primary block" data-draft>다음 · 등록 정보 확인</button>
      </form><div data-stage hidden></div>`;
    const form = get('[data-product]'), stage = get('[data-stage]');
    const file = get('[type=file]'), preview = get('.ep-file img'), remove = get('[data-remove]');
    const price = form.elements.price, draft = get('[data-draft]');
    const formatter = new Intl.NumberFormat('ko-KR');
    price.addEventListener('input', () => {
      const digits = price.value.replace(/,/g, '');
      if (/^[0-9]{1,10}$/.test(digits)) {
        const right = price.value.slice(price.selectionStart).replace(/,/g, '').length;
        price.value = formatter.format(Number(digits));
        let at = price.value.length, left = right;
        while (at && left) if (price.value[--at] !== ',') left--;
        price.setSelectionRange(at, at);
      }
    });
    function setImage(value) {
      image = value;
      preview.hidden = remove.hidden = !image;
      if (image) preview.src = 'data:image/jpeg;base64,' + image;
      else preview.removeAttribute('src');
      get('.ep-file strong').textContent = image ? '사진 변경' : '＋ 사진 추가';
    }
    file.addEventListener('change', async () => {
      if (!file.files.length) return;
      draft.disabled = file.disabled = remove.disabled = true;
      tell('사진을 준비하고 있습니다…', 'busy');
      try {
        const value = await photo(file.files[0]);
        if (!form.isConnected) return;
        if (!value) throw Error();
        setImage(value);
        tell('');
      } catch {
        if (form.isConnected) {
          setImage('');
          tell('16MB 이하 JPG, PNG, WebP 사진을 선택하세요.', 'error');
        }
      } finally {
        file.value = '';
        draft.disabled = file.disabled = remove.disabled = false;
      }
    });
    remove.addEventListener('click', () => setImage(''));
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (draft.disabled) return;
      const name = form.elements.product.value.trim(), digits = price.value.replace(/,/g, '');
      if (!name || !/^[0-9]{1,10}$/.test(digits) || Number(digits) > 2147483647) {
        return tell('상품명과 원 단위 판매가를 확인하세요.', 'error');
      }
      item = {name, price:Number(digits)};
      run({op:'draft',target,...item}, review, '중복 상품과 매장 분류를 확인하고 있습니다…');
    });
    function review({categories, current, tax}) {
      if (!Array.isArray(categories) || !tax) throw Error();
      form.hidden = true;
      stage.hidden = false;
      stage.innerHTML = `<div class="ep-summary">
        <div data-summary-image></div>
        <div><strong>${esc(item.name)}</strong><div>${formatter.format(item.price)}원</div></div>
        <button class="btn small" data-edit>수정</button></div>
        <div data-review>
          <label class="field"><span>상품 분류</span><select data-category></select></label>
          <p>매장 과세 설정 · <b>${esc(tax)}</b></p>
          <p class="ep-hint">이 매장에 상품${image ? '과 사진' : ''}을 등록합니다. 터치키는 등록 후 선택할 수 있습니다.</p>
          <button class="btn primary block" data-save>상품 등록</button>
          <button class="btn block" data-check hidden>저장 결과만 다시 조회</button>
        </div>`;
      if (image) get('[data-summary-image]').append(preview.cloneNode());
      const select = get('[data-category]'), save = get('[data-save]'), check = get('[data-check]');
      const choices = [...new Set(categories.filter(c => c && !c.includes('선택')))];
      select.add(new Option(choices.length ? '분류 선택' : '불러온 분류가 없습니다', ''));
      for (const c of choices) select.add(new Option(c, c));
      if (choices.includes(current)) select.value = current;
      save.disabled = !select.value;
      select.addEventListener('change', () => { save.disabled = !select.value; });
      click('[data-edit]', () => run({op:'edit', target, item}, () => {
        stage.replaceChildren();
        stage.hidden = true;
        form.hidden = false;
      }, '수정할 수 있도록 준비하고 있습니다…'));
      save.addEventListener('click', async () => {
        if (!select.value || busy) return;
        if (!confirm([target.shop + ' · ' + target.hq + ' / ' + target.store,
          item.name + ' · ' + formatter.format(item.price) + '원', select.value + ' · ' + tax,
          image ? '상품과 사진을 실제 매장에 등록할까요?' : '상품을 실제 매장에 등록할까요?'].join('\n'))) return;
        // A lost response may mean a successful write. Only offer a read-only lookup.
        get('[data-edit]').hidden = save.hidden = select.disabled = true;
        const result = await run({op:'save',target,item,category:select.value,tax}, null,
          '상품을 등록하고 상품코드를 확인하고 있습니다…', reason => {
            // Category validation is performed before any save is attempted.
            if (reason === 'category') get('[data-edit]').hidden = save.hidden = select.disabled = false;
          });
        if (!stage.isConnected) return;
        if (result?.code) await complete(result.code);
        else if (save.hidden) check.hidden = false;
      });
      check.addEventListener('click', async () => {
        const result = await run({op:'saved',target,item}, null, '저장 결과를 조회하고 있습니다…');
        if (stage.isConnected && result?.code) await complete(result.code);
      });
    }
    async function complete(savedCode) {
      code = savedCode;
      get('[data-review]').remove();
      form.remove();
      stage.insertAdjacentHTML('beforeend', `<div class="ep-success">
        <strong>상품 등록 완료</strong><span>상품코드 ${esc(code)}</span>
        <span data-photo></span></div>
        <div data-keys><button class="btn primary block" data-groups>터치키 배치</button></div>
        <button class="btn block" data-another>이 매장에 다른 상품 등록</button>`);
      click('[data-another]', () => run({op:'another',target,item,code}, product, '새 상품을 준비하고 있습니다…'));
      click('[data-groups]', async () => {
        const result = await run({op:'groups',target,item,code}, null, '터치키 분류를 불러오고 있습니다…');
        if (!stage.isConnected || !result) return;
        if (!result.groups?.length) return tell('이 매장에 등록된 터치키 분류가 없습니다.');
        keys(result.groups);
      });
      if (image) {
        const result = await run({op:'photo',target,item,code,photo:image}, null, '상품 사진을 등록하고 있습니다…');
        if (stage.isConnected) get('[data-photo]').textContent = result ? '사진 등록 완료' : '사진 등록 미확인';
      }
    }
  }
  function keys(groups) {
    progress(3);
    const area = get('[data-keys]');
    area.innerHTML = `<h3>터치키 위치 선택</h3>
      <div class="ep-layout">
        <select aria-label="터치키 분류"></select>
        <select aria-label="페이지"><option value="1">1쪽</option></select>
      </div>
      <p class="ep-hint">숫자가 표시된 빈칸을 선택하세요.</p>
      <button class="btn" data-load hidden>빈칸 다시 조회</button><div class="ep-grid"></div>`;
    const [group, page] = area.querySelectorAll('select'), grid = get('.ep-grid'), retry = get('[data-load]');
    for (const g of groups) group.add(new Option(g, g));
    group.addEventListener('change', () => { page.value = '1'; load(); });
    page.addEventListener('change', load);
    retry.addEventListener('click', load);
    async function load() {
      const args = {target,item,code,group:group.value,page:Number(page.value)};
      grid.replaceChildren();
      retry.hidden = true;
      const result = await run({op:'grid',...args}, null, '빈 위치를 확인하고 있습니다…');
      if (!grid.isConnected) return;
      if (!result) { retry.hidden = false; return; }
      const {used, count} = result;
      page.replaceChildren(...Array.from({length:count},(_,i)=>new Option((i+1)+'쪽', String(i+1))));
      page.value = String(args.page);
      if (used.every(Boolean)) tell('이 페이지에는 빈칸이 없습니다. 다른 페이지나 분류를 선택하세요.');
      used.forEach((occupied, i) => {
        const b = document.createElement('button'), position = i + 1;
        b.className = 'btn';
        b.textContent = occupied ? '사용' : String(position);
        b.setAttribute('aria-label', position + (occupied ? '번 사용 중' : '번 빈칸'));
        b.disabled = occupied;
        b.addEventListener('click', async () => {
          const label = args.group + ' · ' + args.page + '쪽 ' + position + '번';
          if (!confirm(item.name + '\n' + label + '에 터치키를 등록할까요?')) return;
          // Never retry a placement automatically after an uncertain outcome.
          area.inert = true;
          const result = await run({op:'key',...args,position}, null, '터치키를 등록하고 있습니다…');
          if (!area.isConnected) return;
          area.inert = false;
          area.replaceChildren();
          if (result) {
            progress(4);
            area.innerHTML = '<div class="ep-success"><strong>터치키 등록 완료</strong><span>' + esc(label) + '</span></div>';
          } else area.textContent = label + ' · 터치키 등록 미확인';
        });
        grid.append(b);
      });
    }
    load();
  }
}
