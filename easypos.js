// All selections are scoped to this render. Never persist drafts, images or tokens.
async function photo(file) {
  if (!file) return '';
  if (file.size > 16 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error();
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    for (const size of [1280, 960, 640]) {
      const scale = Math.min(1, size / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', .88).split(',')[1];
      if (data && data.length < 1398100) return data;
    }
    throw Error();
  } finally { img.close(); }
}

// The PC client connects two temporary browser contexts. No cross-site credential sharing.
function showDesktop(main, sb, user, esc, liveSearch) {
  const connected = typeof window.partnerEasypos === 'function';
  main.innerHTML = `<div class="iss-head"><div><h2>이지포스 상품등록</h2>
    <p>총관리자 전용 · 실제 매장입니다. 저장은 이지포스에서 직접 해 주세요.</p></div></div>
    <section class="card ep-products" style="max-width:680px;margin:auto;padding:20px;overflow-wrap:anywhere">
      <div data-actions></div><p role="status" aria-live="polite"></p><div data-results></div>
    </section>`;
  const card = main.querySelector('.ep-products');
  const actions = card.querySelector('[data-actions]'), results = card.querySelector('[data-results]');
  const status = card.querySelector('[role=status]');
  if (!connected) {
    actions.innerHTML = `<h3>이지포스에서 직접 등록</h3>
      <p>대리점 계정으로 로그인한 뒤 가맹점조회에서 매장을 검색하세요. 해당 행의 Go를 누르고 기초정보 → 상품관리 → 상품등록으로 이동하세요.</p>
      <a class="btn primary" href="https://smart.easypos.net/index.jsp" target="_blank" rel="noopener noreferrer">이지포스 로그인 ↗</a>
      <hr><h3>파트너스에서 매장 조회와 상품 입력</h3>
      <p>PC 연결 프로그램을 실행하면 이 메뉴에서 실제 매장을 선택하고 상품명과 가격을 넘길 수 있습니다. 일반 브라우저에서는 다른 사이트의 로그인 정보를 읽을 수 없습니다.</p>
      <p>비공개 저장소에 로그인한 뒤 압축을 풀어 주세요. Python 3.12가 설치된 Windows에서는 start.cmd를 실행하세요. macOS는 터미널에서 sh start.sh를 실행하세요. 처음에는 Playwright와 Chromium을 설치합니다.</p>
      <a class="btn ghost" href="https://github.com/hoyskinw-hub/channel/raw/86026c5262a526f8f264bf65790ca59d6ce23b19/EasyPOS.zip" target="_blank" rel="noopener noreferrer">PC 연결 프로그램 받기 ↗</a>
      <p>새로 열린 파트너스에 총관리자로 로그인하고 이 메뉴를 다시 열어 주세요. 파트너스 창을 닫으면 연결된 이지포스 창도 종료됩니다.</p>`;
    return;
  }
  window.checkPartnerAdmin = async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!card.isConnected || session?.user.id !== user) throw Error();
    const { data, error } = await sb.rpc('is_admin');
    if (error || data !== true) throw Error();
  };
  let busy = false;
  async function send(job, done) {
    if (busy) return;
    busy = true;
    status.textContent = '이지포스 화면을 확인하고 있습니다…';
    try {
      const result = await window.partnerEasypos(job);
      if (!card.isConnected) return;
      if (!result.ok) throw Error();
      status.textContent = '';
      done(result);
    } catch {
      status.textContent = ({
        login: '총관리자 로그인과 인터넷 연결을 확인해 주세요.',
        stores: '이지포스 가맹점조회 화면과 검색 조건을 확인하세요. 조회 결과가 없거나 소속을 확인할 수 없습니다.',
        select: '이지포스의 공지 창을 닫고 매장과 상품등록 화면을 확인하세요. 전환 도중이면 같은 매장을 다시 눌러 주세요.',
        draft: '자동 입력을 확인하지 못했습니다. 이지포스에서 중복 상품과 현재 입력 상태를 먼저 확인하세요. 자동 저장하지 않았습니다.',
      })[job.op];
    } finally { busy = false; }
  }
  actions.innerHTML = `<button class="btn primary" data-login>이지포스 로그인</button>
    <p>열린 이지포스 창에서 대리점 계정으로 로그인하고 가맹점조회를 열어 주세요. 두 창을 모두 유지하세요.</p>
    <label class="field"><span>매장코드 (선택)</span><input type="text" maxlength="6" inputmode="numeric" placeholder="6자리, 앞의 0 포함"></label>
    <button class="btn ghost" data-query>관리 매장 조회</button>`;
  actions.querySelector('[data-login]').addEventListener('click', () => send({op:'login'}, () => {}));
  actions.querySelector('[data-query]').addEventListener('click', () => {
    if (busy) return;
    const code = actions.querySelector('input').value.trim();
    if (code && !/^[0-9]{6}$/.test(code)) {
      status.textContent = '매장코드 6자리를 입력하세요.';
      return;
    }
    results.replaceChildren();
    send({op:'stores', code}, ({stores}) => {
      results.innerHTML = `<label class="field"><span>현재 조회된 매장 검색</span><input type="search" placeholder="이름 또는 코드"></label>
        <p>이지포스에 표시된 매장만 가져옵니다. 목록에 없으면 위에서 6자리 코드로 조회하세요.</p><div data-list style="display:grid;gap:8px"></div>`;
      const input = results.querySelector('input'), list = results.querySelector('[data-list]');
      const filter = () => {
        const q = input.value.replace(/\s/g, '').toLowerCase();
        list.replaceChildren();
        for (const target of stores) {
          const label = target.shop + ' · ' + target.hq + ' / ' + target.store;
          if (!label.replace(/\s/g, '').toLowerCase().includes(q)) continue;
          const button = document.createElement('button');
          button.className = 'btn ghost';
          button.textContent = label;
          button.addEventListener('click', () => send({op:'select',target}, () => edit(target, label)));
          list.append(button);
        }
        status.textContent = list.childElementCount + '개 매장';
      };
      liveSearch(input, filter);
      filter();
    });
  });
  function edit(target, label) {
    actions.hidden = true;
    results.innerHTML = `<h3>${esc(label)}</h3><form>
      <label class="field"><span>상품명</span><input type="text" name="product" maxlength="100" required></label>
      <label class="field"><span>판매가(원)</span><input type="text" name="price" inputmode="numeric" pattern="[0-9]{1,10}" required></label>
      <p>분류와 세금을 확인하고 이지포스에서 직접 저장하세요. 사진은 부가정보B에서, 터치키는 터치키관리에서 설정하세요.</p>
      <button type="submit" class="btn primary">이지포스에 입력하기</button></form>
      <p>매장을 바꾸려면 이지포스에서 관리자로 돌아간 뒤 이 메뉴를 다시 여세요.</p>`;
    const form = results.querySelector('form');
    form.addEventListener('submit', event => {
      event.preventDefault();
      const name = form.elements.product.value.trim(), price = Number(form.elements.price.value);
      if (busy || !name || price > 2147483647) return;
      if (!confirm(label + '\n' + name + ' · ' + price.toLocaleString('ko-KR') + '원\n상품등록 화면에 입력할까요? 저장은 직접 해 주세요.')) return;
      form.querySelector('button').disabled = true;
      send({op:'draft', target, name, price}, () => {
        status.textContent = '입력 완료 · 이지포스에서 매장과 상품을 확인하고 직접 저장하세요.';
      });
    });
  }
}

export async function showProducts(main, { sb, esc, liveSearch, user, desktop }) {
  const { data: profile, error } = await sb.from('profiles').select('id,role,status').eq('id', user).single();
  if (error || !main.isConnected || profile?.id !== user || profile.role !== 'admin' || profile.status !== 'approved') return;
  const production = location.origin === 'https://hoyskinw-hub.github.io' &&
    location.pathname.startsWith('/kicc-partner/');
  if (production || document.documentElement.hasAttribute('data-ep-trial')) {
    const { openTrial } = await import('./easypos-web.js?v=5428baf');
    if (main.isConnected) return openTrial(main, {sb, user, esc, liveSearch, photo,
      endpoint: production ? 'https://erp.ssokpos.com/partner-easypos' : location.origin + '/trial'});
    return;
  }
  if (desktop) return showDesktop(main, sb, user, esc, liveSearch);
  main.innerHTML = `<div class="iss-head"><div><h2>이지포스 상품등록</h2>
    <p>총관리자 전용 · 실제 이지포스에 등록됩니다.</p></div></div>
    <section class="card ep-products" style="max-width:680px;margin:auto;padding:20px;overflow-wrap:anywhere">
      <div data-content></div><p role="status" aria-live="polite"></p></section>`;
  const root = main.querySelector('[data-content]'), msg = main.querySelector('[role=status]');
  const get = (q) => root.querySelector(q);
  const retry = (text, fn) => {
    msg.textContent = text;
    root.innerHTML = '<button class="btn ghost">다시 조회</button>';
    get('button').onclick = fn;
  };
  async function request(data) {
    const { data: { session } } = await sb.auth.getSession();
    if (!root.isConnected || session?.user.id !== user) throw Error();
    if (location.origin !== 'https://kiccpartner.ssokpos.com') throw Error();
    const res = await fetch('/api/partner-easypos', {
      method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify(data), signal: AbortSignal.timeout(110000),
    });
    const result = await res.json();
    const current = await sb.auth.getSession();
    if (!root.isConnected || current.data.session?.user.id !== user) {
      root.replaceChildren();
      throw Error();
    }
    return result;
  }

  async function stores() {
    root.replaceChildren();
    msg.textContent = '이지포스 연결을 확인하고 있습니다…';
    try {
      {
        const { data, error } = await sb.rpc('my_easypos_link');
        if (error || data?.actor !== user || data?.admin_test !== true) {
          msg.textContent = '총관리자 시험 계정이 연결되지 않았습니다.';
          return;
        }
      }
      msg.textContent = '관리 매장을 불러오고 있습니다…';
      const result = await request({ op: 'stores' });
      if (!result.ok) throw Error();
      const list = result.stores;
      root.innerHTML = `<label class="field"><span>매장 검색</span><input type="search" placeholder="매장명, 본부코드 또는 매장코드"></label>
        <div data-list style="display:grid;gap:8px;max-height:52vh;overflow:auto"></div>`;
      const input = get('input'), box = get('[data-list]');
      const filter = () => {
        const q = input.value.replace(/\s/g, '').toLowerCase();
        const matches = list.filter(s => [s.shop,s.store,s.hq].some(v => v.replace(/\s/g, '').toLowerCase().includes(q)));
        box.replaceChildren();
        box.scrollTop = 0;
        let shown = 0;
        const more = document.createElement('button');
        more.className = 'btn ghost';
        more.textContent = '매장 더 보기';
        const append = () => {
          more.remove();
          for (const s of matches.slice(shown, shown + 50)) {
            const b = document.createElement('button');
            b.className = 'btn ghost';
            b.textContent = s.shop + ' · ' + s.hq + ' / ' + s.store;
            b.addEventListener('click', () => load(s));
            box.append(b);
          }
          shown += 50;
          if (shown < matches.length) box.append(more);
        };
        more.addEventListener('click', append);
        append();
        msg.textContent = !list.length ? '관리 매장이 없습니다.' : matches.length ? matches.length + '개 매장' : '검색 결과가 없습니다.';
      };
      liveSearch(input, filter);
      filter();
    } catch {
      retry('매장을 조회할 수 없습니다. 이지포스 연결 상태와 이용 주소를 확인해 주세요.', stores);
    }
  }

  async function load(target) {
    const { hq, shop, store } = target;
    const label = shop + ' · ' + hq + ' / ' + store;
    root.replaceChildren();
    msg.textContent = label + ' 상품 분류와 터치키를 확인하고 있습니다…';
    let catalog;
    try {
      catalog = await request({ op: 'load', hq, store, shop });
      if (!catalog.ok) throw Error();
    } catch {
      return retry('매장 권한 또는 상품 목록을 확인하지 못했습니다. 매장을 다시 선택해 주세요.', stores);
    }
    msg.textContent = '';
    const { categories, pages, slots, revision, writable } = catalog;
    root.innerHTML = `<button class="link" data-back>‹ 매장 변경</button><h3>${esc(label)}</h3>
      <form><fieldset style="border:0;padding:0;min-width:0;display:grid;gap:12px">
      <label class="field"><span>상품명</span><input type="text" name="product" maxlength="100" required placeholder="예) 아이스 아메리카노"></label>
      <label class="field"><span>판매가(원)</span><input type="text" name="price" inputmode="numeric" pattern="[0-9]{1,10}" required placeholder="예) 4500"></label>
      <label class="field"><span>상품 분류</span><select name="category" required>
      ${categories.length === 1 ? '' : '<option value="">분류 선택</option>'}
      ${categories.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label class="field"><span>세금</span><select name="tax"><option>과세 · 포함</option><option>과세 · 별도</option><option>면세</option></select></label>
      <label class="field"><span>바코드 (선택)</span><input type="text" name="barcode" maxlength="64"></label>
      <label class="field"><span>상품 사진 (선택)</span><input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>
      <div data-preview hidden><img alt="등록할 상품 사진" width="96" height="96" style="object-fit:contain">
        <button type="button" class="link">사진 제거</button></div>
      <label class="field"><span>터치키 (선택)</span><select name="layout"><option value="">배치하지 않음</option>
      ${pages.map((p,i) => `<option value="${i}">${esc(p.group)} · ${p.page}쪽</option>`).join('')}</select></label>
      <div data-grid style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px"></div>
      <button class="btn primary" type="submit">이지포스에 등록</button>
      </fieldset></form><button class="btn primary" data-resume style="display:none">결과 확인 · 남은 단계 이어서</button>`;
    const form = get('form'), f = form.elements, grid = get('[data-grid]'), resume = get('[data-resume]');
    const back = get('[data-back]'), fields = get('fieldset');
    back.onclick = stores;
    if (!writable || !categories.length) {
      fields.disabled = true;
      msg.textContent = !writable ? '현재 조회만 가능합니다. 상품등록 권한을 확인해 주세요.' : '등록 가능한 상품 분류가 없습니다.';
      return;
    }
    let key = null, pending, picture = '', processing = false;
    const preview = get('[data-preview]'), image = get('[data-preview] img');
    get('[data-preview] button').addEventListener('click', () => {
      f.image.value = picture = '';
      image.removeAttribute('src');
      preview.hidden = true;
    });
    const submitButton = get('[type=submit]');
    f.image.addEventListener('change', async () => {
      processing = true;
      preview.hidden = true;
      f.image.disabled = submitButton.disabled = true;
      msg.textContent = '사진을 준비하고 있습니다…';
      try {
        picture = await photo(f.image.files[0]);
        if (picture) image.src = 'data:image/jpeg;base64,' + picture;
        preview.hidden = !picture;
        msg.textContent = '';
      } catch {
        f.image.value = picture = '';
        msg.textContent = '16MB 이하 JPG·PNG·WebP 사진을 다시 선택하세요.';
      } finally {
        processing = false;
        f.image.disabled = submitButton.disabled = false;
      }
    });
    f.layout.onchange = () => {
      key = null;
      grid.replaceChildren();
      if (!f.layout.value) return;
      const p = pages[Number(f.layout.value)];
      for (let position = 1; position <= 28; position++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.disabled = slots.some(s => s.group === p.group && s.page === p.page && s.position === position);
        b.textContent = b.disabled ? '사용' : position;
        b.style.cssText = 'min-height:40px;padding:0;border:1px solid #ccd5e0;border-radius:6px';
        b.onclick = () => {
          key = { ...p, position };
          grid.querySelectorAll('button').forEach(x => {
            x.setAttribute('aria-pressed', String(x === b));
            x.style.background = x === b ? '#c3e4ff' : '';
          });
        };
        grid.append(b);
      }
    };
    async function submit() {
      resume.style.display = 'none';
      back.disabled = true;
      msg.textContent = '등록 결과를 확인하고 있습니다. 화면을 유지해 주세요.';
      let result;
      try { result = await request(pending); } catch { result = { status: 'unknown' }; }
      back.disabled = false;
      if (result.status === 'done') {
        root.innerHTML = '<button class="btn primary" data-next>같은 매장에 추가 등록</button> <button class="btn ghost" data-other>매장 변경</button>';
        get('[data-next]').onclick = () => load(target);
        get('[data-other]').onclick = stores;
        msg.textContent = label + ' · ' + pending.item.name + ' 등록 완료 · 상품코드 ' + result.code + ' (단말 동기화는 별도)';
        pending = null;
        return;
      }
      if (['changed','blocked','denied'].includes(result.status)) {
        msg.textContent = '중복 상품, 목록 변경 또는 등록 권한을 확인하고 매장을 다시 조회해 주세요.';
        return;
      }
      msg.textContent = ({ photo: '상품은 등록됐습니다. 사진을 확인해 주세요.', key: '상품은 등록됐습니다. 터치키를 확인해 주세요.',
        busy: '이 대리점의 다른 작업이 진행 중입니다.' })[result.status] ||
        '결과를 확인하지 못했습니다. 새로 등록하지 말고 같은 요청의 결과를 확인하세요.';
      resume.style.display = '';
    }
    resume.onclick = submit;
    form.onsubmit = async e => {
      e.preventDefault();
      if (fields.disabled || processing) return;
      const item = { name: f.product.value.trim(), price: Number(f.price.value), tax: f.tax.value,
        category: f.category.value, barcode: f.barcode.value.trim() };
      if (!item.name || item.price > 2147483647 || (f.layout.value && !key)) {
        msg.textContent = '상품명과 판매가, 선택한 터치키의 빈칸을 확인하세요.';
        return;
      }
      if (!confirm(label + '\n' + item.name + ' · ' + item.price.toLocaleString('ko-KR') + '원 · ' + item.tax + (picture ? '\n사진 포함' : '\n사진 없음') +
          (key ? '\n' + key.group + ' ' + key.page + '쪽 ' + key.position + '번' : '') + '\n이 매장에 등록할까요?')) return;
      fields.disabled = back.disabled = true;
      pending = { op: 'product', hq, store, shop, item, key, revision,
        id: crypto.randomUUID(), photo: picture };
      await submit();
    };
  }
  await stores();
}
