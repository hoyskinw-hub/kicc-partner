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

// Each visit starts a fresh, in-memory exercise. No portal or EasyPOS writes.
function practiceSession() {
  const stores = ['연습 카페 강남점', '연습 카페 서울역점', '연습 베이커리 부산점']
    .map((shop, i) => ({ shop, hq: 'TST', store: String(i + 1).padStart(6, '0'), items: [] }));
  const pages = [{ group: '기본', page: 1 }, { group: '기본', page: 2 }];
  return data => {
    if (data.op === 'stores') return { ok: true, stores };
    const store = stores.find(s => s.store === data.store && s.shop === data.shop && s.hq === data.hq);
    if (!store) return { status: 'denied' };
    const slots = [1, 2, 7].map(position => ({ ...pages[0], position }))
      .concat(store.items.map(i => i.key).filter(Boolean));
    if (data.op === 'load') return { ok: true, writable: true, revision: store.items.length,
      categories: ['음료', '디저트', '기타'], pages, slots };
    const { item, key } = data;
    if (data.op !== 'product' || data.revision !== store.items.length ||
        store.items.some(i => i.name === item.name || (item.barcode && i.barcode === item.barcode)) ||
        (key && slots.some(s => s.page === key.page && s.position === key.position))) return { status: 'changed' };
    store.items.push({ name: item.name, barcode: item.barcode, key });
    return { status: 'done', code: 'TEST-' + store.items.length };
  };
}

export async function showProducts(main, { sb, esc, liveSearch, user, simulation }) {
  const { data: profile, error } = await sb.from('profiles').select('id,role,status').eq('id', user).single();
  if (error || !main.isConnected || profile?.id !== user || profile.role !== 'admin' || profile.status !== 'approved') return;
  const practice = simulation === true ? practiceSession() : null;
  main.innerHTML = `<div class="iss-head"><div><h2>이지포스 상품등록</h2>
    <p>${practice ? '총관리자 전용 · 가상 매장 시험입니다. 실제 이지포스에 전송되지 않으며 메뉴를 나가면 초기화됩니다.' : '총관리자 전용 · 실제 이지포스에 등록됩니다.'}</p></div></div>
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
    if (practice) return practice(data);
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
      if (!practice) {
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
      <button class="btn primary" type="submit">${practice ? '가상 매장에 시험 등록' : '이지포스에 등록'}</button>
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
        if (practice) {
          const { item, key, photo } = pending;
          msg.textContent = [label, '시험 등록 완료', item.name, item.price.toLocaleString('ko-KR') + '원',
            item.category, item.tax, key ? key.group + ' ' + key.page + '쪽 ' + key.position + '번' : '터치키 없음',
            photo ? '사진 포함' : '사진 없음', '실제 전송 없음'].join(' · ');
          if (photo) {
            const thumb = document.createElement('img');
            thumb.alt = '시험 등록한 상품 사진';
            thumb.src = 'data:image/jpeg;base64,' + photo;
            thumb.style.cssText = 'display:block;max-width:100%;max-height:200px;margin-bottom:16px';
            root.prepend(thumb);
          }
        } else msg.textContent = label + ' · ' + pending.item.name + ' 등록 완료 · 상품코드 ' + result.code + ' (단말 동기화는 별도)';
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
          (key ? '\n' + key.group + ' ' + key.page + '쪽 ' + key.position + '번' : '') + (practice ? '\n가상 매장에 시험 등록할까요? 실제 전송은 없습니다.' : '\n이 매장에 등록할까요?'))) return;
      fields.disabled = back.disabled = true;
      pending = { op: 'product', hq, store, shop, item, key, revision,
        id: crypto.randomUUID(), photo: picture };
      await submit();
    };
  }
  await stores();
}
