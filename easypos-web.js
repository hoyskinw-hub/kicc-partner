import RFB from './vendor/novnc/core/rfb.js';

export async function openTrial(main, {sb, user, esc, liveSearch, photo, endpoint}) {
  main.innerHTML = `<section class="ep-web">
    <h2>이지포스 상품등록</h2>
    <p>총관리자 전용 · 실제 매장에 반영됩니다. 매장과 상품을 확인한 후 저장하세요.</p>
    <div class="card ep-work">
      <div data-toolbar><button class="btn primary" data-start>이지포스 로그인 시작</button>
      <button class="btn ghost" data-end hidden>연결 종료</button></div>
      <p role="status" aria-live="polite"></p>
      <div data-steps></div>
    </div>
    <div class="card ep-remote" hidden>
      <div data-toolbar><b>이지포스 공식 화면</b> <span>smart.easypos.net</span>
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
  const tell = text => { status.textContent = text; };
  const click = (q, fn) => get(q).addEventListener('click', fn);
  tell('10분 동안 조작이 없거나 연결 후 30분이 지나면 종료됩니다.');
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
    start.hidden = false;
    tell('연결이 종료됐습니다. 저장 여부는 이지포스에서 확인하세요.');
  }
  const observer = new MutationObserver(() => {
    if (!root.isConnected) { observer.disconnect(); stop(); }
  });
  observer.observe(document.body, {subtree:true,childList:true});
  async function run(data, done) {
    if (busy) return;
    const activeSession = session;
    busy = true;
    steps.inert = true;
    if (rfb) rfb.viewOnly = true;
    tell('처리 중입니다. 이지포스 화면을 잠시 그대로 두세요.');
    try {
      const result = await request(data);
      if (session !== activeSession) return;
      if (!result.ok) {
        tell(({denied:'총관리자 권한 또는 로그인 유효 시간을 확인하세요.',busy:'다른 시험 연결이 사용 중입니다. 기존 창에서 연결을 종료하세요.',
          category:'아래 공식 화면에서 상품 분류를 선택하세요.',duplicate:'이미 요청한 작업입니다. 실제 반영 결과를 먼저 확인하세요.',
          item:'상품명, 가격, 상품코드와 현재 화면을 확인하세요.', key:'터치키 분류와 빈 위치를 다시 확인하세요.'})[result.status] ||
          '아래 공식 화면의 안내와 현재 매장을 확인하세요. 저장을 요청했다면 결과 확인 전 다시 등록하지 마세요.');
        return;
      }
      if (!root.isConnected || (data.op !== 'start' && !session)) return;
      tell('');
      await done(result);
    } catch {
      tell('연결을 확인하세요. 처리 중이었다면 이지포스에서 결과를 확인하고 중복 등록을 피하세요.');
    } finally {
      busy = steps.inert = false;
      if (rfb) rfb.viewOnly = false;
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
    const ws = new WebSocket(endpoint.replace(/^https:/, 'wss:') + '/screen');
    socket = ws;
    ws.addEventListener('close', () => { if (ws === socket) stop(); });
    ws.addEventListener('open', () => {
      if (socket !== ws) return;
      ws.send(JSON.stringify({session,token:bearer}));
      rfb = new RFB(display, ws);
      rfb.scaleViewport = true;
      rfb.addEventListener('connect', () => {
        tell('아래 공식 화면에서 대리점 계정으로 로그인하면 관리 매장을 자동으로 불러옵니다.');
        lastInput = Date.now();
        heartbeat = setInterval(() => {
          if (busy || !session) return;
          if (Date.now() - lastInput > 600000) return stop();
          request({op:'active'}).then(r => { if (r.status === 'denied') stop(); }).catch(stop);
        }, 60000);
        directory();
      });
    });
    start.hidden = true;
    end.hidden = remote.hidden = false;
    tell('공식 화면을 연결하고 있습니다…');
  }));
  function directory() {
    const id = session;
    const stores = new Map();
    let pending, queued, finished = false, timer, failures = 0;
    const current = () => session === id && root.isConnected && !target;
    steps.innerHTML = `<div data-picker hidden>
      <h3>관리 매장 선택</h3>
      <form class="ep-line"><input aria-label="매장명 또는 매장코드" type="search"
        placeholder="매장명 또는 매장코드" enterkeyhint="search" autocomplete="off" maxlength="100">
        <button class="btn ghost">검색</button></form>
      <small data-count></small><div class="ep-shops"></div></div>
      <button class="btn ghost" data-retry hidden>매장 다시 불러오기</button>`;
    const picker = get('[data-picker]'), input = get('.ep-line input'), list = get('.ep-shops');
    const retry = get('[data-retry]'), count = get('[data-count]');
    const normalize = s => s.normalize('NFC').replace(/\s/g,'').toLowerCase();
    function render() {
      const q = normalize(input.value);
      const matches = [...stores.values()].filter(s => normalize(s.shop).includes(q) ||
        normalize(s.hq + s.store).includes(q));
      count.textContent = matches.length + '개 일치 · ' + stores.size + '개 불러옴' +
        (finished ? '' : ' · 추가 조회 중');
      const pos = list.scrollTop;
      list.replaceChildren();
      for (const shop of matches) {
        const b = document.createElement('button');
        b.className = 'btn ghost';
        b.innerHTML = '<strong>' + esc(shop.shop) + '</strong><small>' +
          esc(shop.hq) + ' / ' + esc(shop.store) + '</small>';
        b.onclick = () => select(shop);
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
        product(shop.shop + ' · ' + shop.hq + ' / ' + shop.store);
        steps.scrollIntoView({block:'start'});
      });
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
      try {
        const result = await request({op, code});
        if (!current()) return;
        if (result.status === 'denied') return stop();
        if (queued) return;
        if (result.waiting || result.status === 'busy') {
          timer = setTimeout(() => load(op, code), 2500);
          return;
        }
        if (!result.ok) throw Error();
        failures = 0;
        if (op !== 'more') stores.clear();
        retry.textContent = op === 'stores' ? '관리 매장 전체 보기' : '매장 다시 불러오기';
        for (const s of result.stores) stores.set(s.hq + s.store, s);
        finished = !result.more;
        if (picker.hidden) {
          keyboard.blur();
          picker.hidden = false;
          steps.scrollIntoView({block:'start'});
        }
        tell('관리 매장을 선택하면 상품등록 화면이 열립니다.');
        retry.hidden = !finished;
        render();
        if (!finished) timer = setTimeout(() => load('more'), 150);
      } catch {
        if (!current() || queued) return;
        finished = true;
        if (!picker.hidden) render();
        tell('아래 이지포스 화면에 공지가 있다면 닫아 주세요. 매장 목록을 다시 불러올 수 있습니다.');
        retry.hidden = false;
        if (op === 'directory' && ++failures < 4) timer = setTimeout(() => load(op), 3500);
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
  function product(label) {
    steps.innerHTML = `<h3>${esc(label)}</h3>
      <form><label class="field"><span>상품명</span><input name="product" type="text" maxlength="100" required></label>
      <label class="field"><span>판매가(원)</span><input name="price" type="text" inputmode="numeric" pattern="[0-9]{1,10}" required></label>
      <button class="btn primary">등록 전 확인</button></form><div data-stage></div>`;
    const form = get('form'), stage = get('[data-stage]');
    form.onsubmit = e => {
      e.preventDefault();
      item = {name:form.elements.product.value.trim(),price:Number(form.elements.price.value)};
      if (!item.name || item.price > 2147483647) return tell('상품명과 가격을 확인하세요.');
      run({op:'draft',target,...item}, () => {
        form.querySelectorAll('input,button').forEach(el => el.disabled = true);
        tell('공식 화면에서 분류·세금과 상품 정보를 확인한 후 저장하세요.');
        stage.innerHTML = '<button class="btn primary" data-save>실제 상품 저장</button> <button class="btn ghost" data-check disabled>저장 결과 조회</button>';
        click('[data-save]', () => {
          if (!confirm(label + '\n' + item.name + ' · ' + item.price.toLocaleString('ko-KR') + '원\n이 매장에 실제 저장할까요?')) return;
          get('[data-check]').disabled = false;
          run({op:'save',target,item}, () => {
            get('[data-save]').disabled = true;
            tell('공식 화면에서 저장 안내를 확인한 후 저장 결과 조회를 누르세요.');
          });
        });
        click('[data-check]', () => run({op:'saved',target,item}, result => {
          code = result.code;
          stage.innerHTML = `<p>상품 확인 완료 · ${esc(code)}</p>
            <label class="field"><span>상품 사진</span><input type="file" accept="image/jpeg,image/png,image/webp"></label>
            <img width="96" height="96" alt="선택한 상품 사진" hidden>
            <button class="btn primary" data-upload disabled>사진 등록</button>
            <button class="btn ghost" data-groups>터치키 분류 조회</button><div data-keys></div>`;
          const file = get('[type=file]'), preview = get('[data-stage] img'), upload = get('[data-upload]');
          file.addEventListener('change', async () => {
            file.disabled = upload.disabled = preview.hidden = true;
            image = '';
            try {
              image = await photo(file.files[0]);
              if (image) {
                preview.src = 'data:image/jpeg;base64,' + image;
                preview.hidden = upload.disabled = false;
              }
            } catch { tell('16MB 이하 JPG·PNG·WebP 사진을 선택하세요.'); }
            finally { file.disabled = false; }
          });
          click('[data-upload]', () => {
            if (!image || !confirm(item.name + '에 이 사진을 등록할까요?')) return;
            run({op:'photo', target,item,code,photo:image}, () => {
              upload.disabled = file.disabled = true;
              tell('사진을 전송했습니다. 아래 이지포스의 성공 안내를 확인하세요.');
            });
          });
          click('[data-groups]', () => {
            if (file.disabled && !image) return tell('사진 처리가 끝날 때까지 기다려 주세요.');
            if (image && !upload.disabled && !confirm('선택한 사진을 등록하지 않고 터치키로 이동할까요?')) return;
            run({op:'groups',target,item,code}, ({groups}) => {
              file.disabled = upload.disabled = true;
              keys(groups);
            });
          });
        }));
      });
    };
  }
  function keys(groups) {
    const area = get('[data-keys]');
    area.innerHTML = `<p>터치키 분류와 페이지</p><select aria-label="분류">${groups.map(g => '<option>'+esc(g)+'</option>').join('')}</select>
      <select aria-label="페이지"><option value="1">1쪽</option></select>
      <button class="btn ghost" data-load>빈칸 조회</button><div class="ep-grid"></div>`;
    const [group, page] = area.querySelectorAll('select'), grid = get('.ep-grid');
    group.onchange = () => { page.value = '1'; grid.replaceChildren(); };
    page.onchange = () => grid.replaceChildren();
    click('[data-load]', () => {
      const args = {target,item,code,group:group.value,page:Number(page.value)};
      run({op:'grid',...args}, ({used,count}) => {
        page.replaceChildren(...Array.from({length:count},(_,i)=>new Option((i+1)+'쪽', String(i+1))));
        page.value = String(args.page);
        grid.replaceChildren();
        used.forEach((occupied,i) => {
          const b = document.createElement('button');
          b.className = 'btn ghost';
          b.textContent = occupied ? '사용' : String(i+1);
          b.disabled = occupied;
          b.addEventListener('click', () => {
            if (!confirm(item.name+' · '+args.group+' '+args.page+'쪽 '+(i+1)+'번에 실제 배치하고 저장할까요?')) return;
            run({op:'key',...args,position:i+1}, () => {
              area.replaceChildren();
              tell('터치키 저장을 요청했습니다. 아래 이지포스 화면에서 결과를 확인하세요.');
            });
          });
          grid.append(b);
        });
      });
    });
  }
}
