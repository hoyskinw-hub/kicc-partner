// Several products typed without a connection. EasyPOS is opened only to register them.
// Drafts and photos stay on this device. The EasyPOS password never reaches this file.
const LIMIT = 20;
const won = n => new Intl.NumberFormat('ko-KR').format(n);
const plain = s => s.replace(/^\d+\s+/, '');

const box = (() => {
  // IndexedDB holds photos too. Without it the draft lasts as long as the page.
  const memory = new Map();
  let opening;
  const open = () => opening ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('ep-batch', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('drafts');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  async function run(mode, fn, spare) {
    try {
      const db = await open();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('drafts', mode), r = fn(tx.objectStore('drafts'));
        tx.oncomplete = () => resolve(r.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } catch { return spare(); }
  }
  return {
    get:key => run('readonly', s => s.get(key), () => memory.get(key)),
    set:(key, value) => { memory.set(key, value); return run('readwrite', s => s.put(value, key), () => {}); },
    del:key => { memory.delete(key); return run('readwrite', s => s.delete(key), () => {}); }
  };
})();

const ITEM = {
  exists:'이미 등록된 상품명입니다', similar:'이름이 비슷한 상품이 있어 안전하게 확인할 수 없습니다',
  query:'이지포스 조회가 오래 걸렸습니다', category:'상품 분류를 매장에서 찾지 못했습니다', tax:'매장의 과세 설정이 저장된 것과 다릅니다',
  stopped:'등록이 멈췄습니다', absent:'조회해 보니 등록되지 않았습니다', saving:'저장 결과를 아직 모릅니다',
  unknown:'저장 결과를 확인하지 못했습니다', photo:'사진이 확인되지 않았습니다', key:'터치키에 넣지 못했습니다',
  key_unknown:'터치키 결과를 확인하지 못했습니다'
};
const BATCH = {
  dealer:'매장을 불러온 계정과 다른 이지포스 계정으로 로그인했습니다.', gone:'이지포스 목록에서 이 매장을 찾지 못했습니다.',
  password:'이 매장은 이지포스에서 비밀번호 변경 창을 먼저 처리해야 합니다. 비밀번호는 바꾸지 않았습니다.', ownership:'대리점 소속을 확인할 수 없어 멈췄습니다.', connection:'이지포스 연결이 끊겨 멈췄습니다.', time:'시간이 오래 걸려 멈췄습니다.',
  denied:'파트너스 권한이나 로그인이 끝나 멈췄습니다.', halted:'요청하신 대로 멈췄습니다.'
};
const STATE = {waiting:'대기', failed:'등록 안 됨', check:'확인 필요', partial:'일부 완료', done:'완료'};
function reason(row) {
  if (!row.reason) return '';
  const both = row.reason === 'photo_key' || row.reason === 'photo_key_unknown';
  const text = both ? ITEM.photo + ', ' + ITEM[row.reason.slice(6)] : ITEM[row.reason] || '처리하지 못했습니다';
  return text + (row.key_place && row.reason.includes('unknown') ? ' · ' + row.key_place : '') + (row.detail ? ' (' + row.detail + ')' : '');
}

// Cells copied from a spreadsheet: name, price, category, touch key class.
export function parse(text) {
  const rows = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const cells = line.split('\t').map(c => c.trim().replace(/^"(.*)"$/, '$1').replace(/\s+/g, ' '));
    if (!cells.some(Boolean)) continue;
    const price = (cells[1] || '').replace(/[,원₩\s]/g, '');
    if (!rows.length && cells[1] && !/\d/.test(price)) continue;    // The heading line
    rows.push({name:cells[0], price, category:cells[2] || '', group:cells[3] || '', photo:''});
  }
  return rows;
}

export function openBatch(panel, {sb, user, esc, liveSearch, photo, request, signIn, tell}) {
  const get = q => panel.querySelector(q);
  const click = (q, fn) => get(q)?.addEventListener('click', fn);
  const same = s => s.normalize('NFC').replace(/\s/g, '').toLowerCase();
  let view = 0, timer;
  const show = html => { clearTimeout(timer); view++; panel.innerHTML = html; panel.closest('.ep-web').scrollIntoView({block:'start'}); return view; };
  const live = mine => mine === view && panel.isConnected;

  async function home() {
    const mine = show('<p class="ep-hint">저장된 매장을 불러오고 있습니다…</p>');
    const stores = [];
    let recent, failed;
    for (let from = 0; !failed; from += 1000) {
      const {data, error} = await sb.from('easypos_stores').select('dealer_code,hq,store,shop,categories,groups,tax')
        .order('shop').order('store').range(from, from + 999);
      if (error) failed = error;
      else stores.push(...data);
      if (!data || data.length < 1000) break;
    }
    if (!failed) {
      const answer = await sb.from('easypos_batches').select('id,shop,state,created_at,beat_at,easypos_batch_items(state)')
        .order('created_at', {ascending:false}).limit(8);
      failed = answer.error;
      recent = answer.data;
    }
    if (!live(mine)) return;
    if (failed) {
      show('<h3>한꺼번에 등록은 아직 준비 중입니다</h3><p class="ep-hint">매장 정보를 읽지 못했습니다. 계속 같은 안내가 나오면 DB 준비(v55)가 필요합니다. 하나씩 등록은 그대로 쓸 수 있습니다.</p>');
      return;
    }
    const load = '<button class="btn" data-load>' + (stores.length ? '매장 목록 새로 받기' : '매장 목록 불러오기') + '</button>';
    show((recent.length ? '<h3>최근 등록</h3><div class="ep-recent"></div>' : '') +
      (stores.length ? `<h3>어느 매장에 등록할까요?</h3>
        <div class="ep-line"><input type="search" aria-label="매장명 또는 매장코드" placeholder="매장명 또는 6자리 코드" autocomplete="off" maxlength="100"></div>
        <small data-count></small><div class="ep-shops"></div>${load}`
      : `<h3>먼저 매장 목록을 한 번 불러옵니다</h3>
        <p class="ep-hint">이지포스에 로그인해 매장 이름과 코드를 저장합니다. 다음부터는 접속하지 않고 바로 고를 수 있습니다.</p>${load}`));
    click('[data-load]', () => signIn('매장 목록을 불러올 이지포스 계정', async () => {}).then(ok => { if (ok) home(); }));
    for (const b of recent) {
      const el = document.createElement('button');
      el.className = 'btn ghost';
      const states = b.easypos_batch_items.map(i => i.state), done = states.filter(s => s === 'done').length;
      el.innerHTML = '<strong>' + esc(b.shop) + '</strong><small>' + new Date(b.created_at).toLocaleString('ko-KR', {month:'numeric', day:'numeric', hour:'numeric', minute:'2-digit'}) +
        ' · ' + states.length + '개 중 ' + done + '개 완료' + (states.includes('check') ? ' · 확인 필요 있음' : '') + '</small>';
      el.addEventListener('click', () => progress(b.id));
      get('.ep-recent').append(el);
    }
    if (!stores.length) return;
    const input = get('.ep-line input'), list = get('.ep-shops');
    function render() {
      const q = same(input.value), found = stores.filter(s => same(s.shop).includes(q) || same(s.hq + s.store).includes(q));
      get('[data-count]').textContent = (q ? found.length + '개 일치 · ' : '') + stores.length + '개 매장';
      list.replaceChildren(...found.slice(0, 50).map(s => {
        const el = document.createElement('button');
        el.className = 'btn ghost';
        el.innerHTML = '<strong>' + esc(s.shop) + '</strong><small>' + esc(s.hq) + ' / ' + esc(s.store) + '</small>';
        el.addEventListener('click', () => s.categories && s.tax ? editor(s) : prepare(s));
        return el;
      }));
      if (found.length > 50) list.insertAdjacentHTML('beforeend', '<p class="ep-hint">더 있습니다. 매장명이나 코드로 검색하세요.</p>');
      if (!found.length) list.textContent = '저장된 목록에 없습니다. 새로 생긴 매장이면 목록을 새로 받으세요.';
    }
    liveSearch(input, render);
    render();
  }
  const bar = shop => `<div class="ep-store"><strong>${esc(shop.shop)}</strong><small>${esc(shop.hq)} / ${esc(shop.store)}</small>
    <button type="button" class="btn small" data-home>매장 목록</button></div>`;
  const target = s => ({hq:s.hq, store:s.store, shop:s.shop});

  function prepare(shop) {
    show(bar(shop) + `<h3>이 매장의 분류를 한 번 불러옵니다</h3>
      <p class="ep-hint">상품 분류와 터치키 분류를 저장합니다. 상품은 등록하지 않습니다.</p>
      <button class="btn primary block" data-info>이지포스에서 분류 불러오기</button>`);
    click('[data-home]', home);
    click('[data-info]', async () => {
      let info;
      const ok = await signIn('분류를 불러올 이지포스 계정', async () => {
        await must({op:'select', target:target(shop)}, shop.shop + ' 매장을 여는 중입니다…');
        info = await must({op:'info', target:target(shop)}, '분류를 불러오고 있습니다…');
      });
      if (!ok || !info) return;
      if (!info.kept) return tell('저장된 매장과 다른 이지포스 계정입니다. 매장 목록을 새로 받아 주세요.', 'error');
      editor(Object.assign(shop, {categories:info.categories, groups:info.groups, tax:info.tax}));
    });
  }
  const FAIL = {running:'이미 진행 중인 등록이 있습니다. 끝난 뒤 다시 눌러 주세요.', refresh:'파트너스 로그인을 새로 한 뒤 다시 시도하세요.',
    photo:'사진을 준비하지 못했습니다. 사진을 다시 골라 주세요.', denied:'총관리자 권한과 로그인 유효 시간을 확인하세요.',
    enter:'이지포스가 매장 화면으로 넘어가지 않았습니다. 다시 시도하세요.', password:'이 매장은 이지포스에서 비밀번호 변경 창을 먼저 처리해야 합니다.', menu:'매장 메뉴를 열지 못했습니다. 다시 시도하세요.',
    gone:BATCH.gone, name:'열린 매장의 이름이 목록과 다릅니다. 매장 목록을 새로 받아 주세요.'};
  async function must(data, text) {
    if (text) tell(text, 'busy');
    const result = await request(data);
    if (!result.ok) throw Error((FAIL[result.status] || '이지포스 작업을 마치지 못했습니다. 잠시 후 다시 시도하세요.') + (result.detail ? ' (' + result.detail + ')' : ''));
    return result;
  }

  async function editor(shop, start) {
    const key = user + '/' + shop.dealer_code + '/' + shop.hq + shop.store;
    const blank = () => ({name:'', price:'', category:rows.at(-1)?.category || '', group:rows.at(-1)?.group || '', photo:''});
    let rows = [];
    const mine = show('<p class="ep-hint">불러오고 있습니다…</p>');
    rows = start || await box.get(key) || [];
    if (!live(mine)) return;
    const categories = shop.categories, groups = shop.groups || [];
    const match = (list, value) => value && (list.find(x => x === value) || list.find(x => same(plain(x)) === same(plain(value)))) || '';
    if (!rows.length) rows.push(blank());
    show(bar(shop) + `<div class="ep-batch-head"><h3>등록할 상품</h3><small>과세 설정: ${esc(shop.tax)}</small></div>
      <p class="ep-hint">엑셀에서 상품명, 판매가, 분류, 터치키 분류 순서로 복사해 첫 상품명 칸에 붙여넣을 수 있습니다. 한 번에 ${LIMIT}개까지입니다.</p>
      <ol class="ep-rows"></ol>
      <button type="button" class="btn" data-add>상품 추가</button>
      <button type="button" class="btn primary block" data-go></button>
      <button type="button" class="btn ghost" data-info>분류 새로 불러오기</button>`);
    const list = get('.ep-rows'), go = get('[data-go]');
    let saving, photos = 0;
    const keep = () => { clearTimeout(saving); saving = setTimeout(() => box.set(key, rows), 300); };
    const filled = () => rows.filter(r => r.name.trim() || r.price || r.photo);
    const count = () => { go.textContent = filled().length ? filled().length + '개 등록' : '등록'; get('[data-add]').disabled = rows.length >= LIMIT; };
    const options = (names, value, none) => `<option value="">${none}</option>` + names.map(c =>
      `<option value="${esc(c)}"${c === value ? ' selected' : ''}>${esc(plain(c))}</option>`).join('');
    function render() {
      list.replaceChildren(...rows.map(line));
      count();
      keep();
    }
    function line(row, i) {
      row.category = match(categories, row.category);
      row.group = match(groups, row.group);
      const li = document.createElement('li');
      li.innerHTML = `<label class="field"><span>상품명</span><input name="name" type="text" maxlength="100" autocomplete="off"></label>
        <label class="field ep-price"><span>판매가</span><input name="price" type="text" inputmode="numeric" maxlength="13" autocomplete="off"><b>원</b></label>
        <label class="field"><span>분류</span><select name="category">${options(categories, row.category, '고르세요')}</select></label>
        <label class="field"><span>터치키</span><select name="group">${options(groups, row.group, '안 넣음')}</select></label>
        <div class="ep-row-end"><label class="btn small ep-pick"><input type="file" accept="image/jpeg,image/png,image/webp" aria-label="상품 사진"><img alt="" hidden><span></span></label>
        <button type="button" class="btn small" data-nophoto>사진 빼기</button>
        <button type="button" class="btn small" data-del>삭제</button></div><p class="ep-row-error" hidden></p>`;
      const q = s => li.querySelector(s), name = q('[name=name]'), price = q('[name=price]');
      name.value = row.name;
      price.value = /^\d+$/.test(row.price) ? won(row.price) : row.price;
      const picture = () => {
        q('img').hidden = q('[data-nophoto]').hidden = !row.photo;
        if (row.photo) q('img').src = 'data:image/jpeg;base64,' + row.photo;
        q('.ep-pick span').textContent = row.photo ? '사진 변경' : '사진 추가';
      };
      picture();
      const clean = () => { q('.ep-row-error').hidden = true; li.classList.remove('ep-bad'); count(); keep(); };
      name.addEventListener('input', () => { row.name = name.value; clean(); });
      price.addEventListener('input', () => { row.price = price.value.replace(/,/g, '').trim(); clean(); });
      price.addEventListener('change', () => { if (/^\d{1,10}$/.test(row.price)) price.value = won(row.price); });
      q('[name=category]').addEventListener('change', e => { row.category = e.target.value; clean(); });
      q('[name=group]').addEventListener('change', e => { row.group = e.target.value; clean(); });
      name.addEventListener('paste', e => {
        const text = e.clipboardData.getData('text/plain');
        if (!/[\t\n]/.test(text.trim())) return;
        e.preventDefault();
        const pasted = parse(text), room = LIMIT - (rows.length - 1);
        // Only the row under the cursor is replaced, and only when it is empty.
        const empty = !row.name.trim() && !row.price && !row.photo;
        const used = pasted.slice(0, empty ? room : room - 1);
        rows.splice(empty ? i : i + 1, empty ? 1 : 0, ...used);
        const unmatched = used.filter(r => r.category && !match(categories, r.category) || r.group && !match(groups, r.group)).length;
        render();
        tell([used.length + '개를 넣었습니다.', pasted.length > used.length && (pasted.length - used.length) + '개는 ' + LIMIT + '개를 넘어 넣지 않았습니다.',
          unmatched && unmatched + '개는 매장에 없는 분류라 비워 두었습니다.'].filter(Boolean).join(' '), pasted.length > used.length || unmatched ? 'error' : '');
      });
      q('[type=file]').addEventListener('change', async e => {
        const file = e.target.files[0];
        if (!file) return;
        photos++;
        try { row.photo = await photo(file); } catch { tell('16MB 이하 JPG, PNG, WebP 사진을 선택하세요.', 'error'); } finally { photos--; e.target.value = ''; }
        if (li.isConnected) { picture(); clean(); }
      });
      q('[data-nophoto]').addEventListener('click', () => { row.photo = ''; picture(); clean(); });
      q('[data-del]').addEventListener('click', () => {
        if ((row.name.trim() || row.photo) && !confirm('이 상품을 목록에서 지울까요?')) return;
        rows.splice(rows.indexOf(row), 1);
        if (!rows.length) rows.push(blank());
        render();
      });
      return li;
    }
    function check() {
      const names = new Map();
      let first;
      rows.forEach((row, i) => {
        if (!filled().includes(row)) return;
        const name = row.name.trim().replace(/\s+/g, ' ');
        const wrong = !name ? '상품명을 적어 주세요' : !/^\d{1,10}$/.test(row.price) || Number(row.price) > 2147483647 ? '판매가를 숫자로 적어 주세요'
          : !row.category ? '분류를 골라 주세요' : names.has(name.toLowerCase()) ? (names.get(name.toLowerCase()) + 1) + '번과 상품명이 같습니다' : '';
        names.set(name.toLowerCase(), i);
        if (!wrong) return;
        const li = list.children[i], p = li.querySelector('.ep-row-error');
        li.classList.add('ep-bad');
        p.textContent = wrong;
        p.hidden = false;
        first ||= li;
      });
      if (first) { first.scrollIntoView({block:'center'}); tell('표시된 상품을 고쳐 주세요.', 'error'); }
      return !first;
    }
    get('[data-add]').addEventListener('click', () => {
      rows.push(blank());
      render();
      list.lastChild.querySelector('input').focus();
    });
    click('[data-home]', () => { box.set(key, rows); home(); });
    click('[data-info]', () => { box.set(key, rows); prepare(shop); });
    go.addEventListener('click', async () => {
      if (photos) return tell('사진을 준비하고 있습니다. 잠시 후 다시 눌러 주세요.');
      const chosen = filled();
      if (!chosen.length) return tell('등록할 상품을 적어 주세요.', 'error');
      if (!check()) return;
      const items = chosen.map((r, i) => ({n:i + 1, name:r.name.trim().replace(/\s+/g, ' '), price:Number(r.price),
        category:r.category, key_group:r.group || null, photo:Boolean(r.photo)}));
      clearTimeout(saving);
      await box.set(key, rows);
      let id;
      const ok = await signIn(shop.shop + '에 ' + items.length + '개 등록', async () => {
        await fresh();
        for (const [i, r] of chosen.entries()) {
          if (r.photo) await must({op:'picture', n:i + 1, photo:r.photo}, '사진을 준비하고 있습니다… ' + (i + 1) + '/' + chosen.length);
        }
        const made = await sb.rpc('easypos_new_batch', {p_dealer:shop.dealer_code, p_hq:shop.hq, p_store:shop.store, p_items:items});
        if (made.error) throw Error('등록할 목록을 저장하지 못했습니다. 저장된 상품은 없습니다.');
        id = made.data;
        // Photos are needed again only for products that turn out not to be registered.
        await box.set('photos/' + id, Object.fromEntries(chosen.map((r, i) => [i + 1, r.photo]).filter(p => p[1])));
        await must({op:'batch', batch:id}, '등록을 시작하고 있습니다…');
        await box.del(key);
        return true;    // The server goes on by itself.
      });
      if (!id) return;
      // A lost answer may still mean a started batch. Ask the record, never start it twice.
      const {data:made} = ok ? {} : await sb.from('easypos_batches').select('state').eq('id', id).single();
      if (ok || made?.state !== 'ready') progress(id);
    });
    render();
  }
  // The server keeps this sign-in for the whole batch. Start with a full one.
  async function fresh() {
    const {error} = await sb.auth.refreshSession();
    if (error) throw Error(FAIL.refresh);
  }

  async function progress(id) {
    let mine = show('<p class="ep-hint">등록 결과를 불러오고 있습니다…</p>'), drawn = '';
    async function poll() {
      const {data:b, error} = await sb.from('easypos_batches').select('*,easypos_batch_items(*)').eq('id', id).single();
      if (!live(mine)) return;
      if (error || !b) {
        timer = setTimeout(poll, 4000);
        return tell('결과를 불러오지 못했습니다. 다시 확인하고 있습니다. 등록은 서버에서 계속됩니다.', 'error');
      }
      const quiet = Date.now() - new Date(b.beat_at) > 300000;
      const running = b.state === 'running' && !quiet || b.state === 'ready' && Date.now() - new Date(b.created_at) < 60000;
      const now = JSON.stringify([b, running]);
      if (now !== drawn) { drawn = now; draw(b, running); }
      if (running) timer = setTimeout(poll, 3000);
      else if (!b.easypos_batch_items.some(i => ['waiting', 'failed', 'check'].includes(i.state))) box.del('photos/' + id);
    }
    function draw(b, running) {
      const items = b.easypos_batch_items.sort((x, y) => x.n - y.n), of = (...s) => items.filter(i => s.includes(i.state));
      const again = of('waiting', 'failed'), unsure = of('check');
      panel.innerHTML = bar(b) + `<h3>${running ? '등록하고 있습니다' : '등록 결과'}</h3>
        <progress max="${items.length}" value="${items.length - of('waiting').length}" aria-label="진행"></progress>
        <p class="ep-hint">${running ? '이 창을 닫아도 서버가 계속 등록합니다. 끝날 때까지 다른 곳에서 같은 이지포스 아이디로 로그인하지 마세요. 연결이 끊길 수 있습니다.'
          : ['done', 'partial', 'check', 'failed', 'waiting'].filter(s => of(s).length).map(s => STATE[s] + ' ' + of(s).length + '개').join(' · ')}</p>
        ${!running && b.state !== 'done' ? '<div class="ep-success" data-warn>' + esc(BATCH[b.reason] || '중간에 멈췄습니다.') + '</div>' : ''}
        <ul class="ep-results">${items.map(i => `<li data-state="${i.state}"><div><strong>${esc(i.name)}</strong><span>${won(i.price)}원</span></div>
          <b>${running && i.reason === 'saving' ? '저장 중' : STATE[i.state]}</b>
          <small>${esc([i.code && '상품코드 ' + i.code, i.state === 'done' && i.key_place && '터치키 ' + i.key_place,
            !(running && (i.reason === 'saving' || i.state === 'partial')) && reason(i)].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>
        ${running ? '<button type="button" class="btn" data-halt>남은 상품 멈추기</button>' : ''}
        ${!running && unsure.length ? `<p class="ep-hint">확인 필요 상품은 이미 등록됐을 수 있습니다. 다시 등록하지 말고 결과부터 확인하세요.</p>
          <button type="button" class="btn primary block" data-look>확인 필요 ${unsure.length}개 결과 조회</button>` : ''}
        ${!running && again.length ? `<button type="button" class="btn block" data-again>등록 안 된 ${again.length}개 고쳐서 다시</button>` : ''}`;
      click('[data-home]', home);
      click('[data-halt]', async e => {
        e.target.disabled = true;
        const result = await request({op:'halt'}).catch(() => ({}));
        tell(result.ok ? '지금 처리 중인 상품까지만 하고 멈춥니다.' : '이 창에서 시작한 등록만 멈출 수 있습니다.', result.ok ? '' : 'error');
      });
      click('[data-look]', async () => {
        const ok = await signIn('결과를 조회할 이지포스 계정', async () => {
          await fresh();
          await must({op:'batch', batch:id, recheck:true}, '결과 조회를 시작하고 있습니다…');
          return true;
        });
        if (ok) progress(id);
      });
      click('[data-again]', async () => {
        const [{data:shop}, photos] = await Promise.all([sb.from('easypos_stores').select('*').eq('dealer_code', b.dealer_code)
          .eq('hq', b.hq).eq('store', b.store).single(), box.get('photos/' + id)]);
        if (!live(mine)) return;
        if (!shop) return tell('저장된 매장이 없습니다. 매장 목록을 새로 받아 주세요.', 'error');
        const rows = again.map(i => ({name:i.name, price:String(i.price), category:i.category, group:i.key_group || '', photo:photos?.[i.n] || ''}));
        const key = user + '/' + shop.dealer_code + '/' + shop.hq + shop.store, draft = (await box.get(key) || []).filter(r => r.name.trim() &&
          !rows.some(x => x.name === r.name.trim().replace(/\s+/g, ' ')));
        const lost = again.filter(i => i.photo && !photos?.[i.n]).length;
        await editor(shop, [...rows, ...draft].slice(0, LIMIT));
        if (lost) tell('사진 ' + lost + '장은 이 기기에 없습니다. 다시 골라 주세요.', 'error');
      });
    }
    poll();
  }
  home();
}
