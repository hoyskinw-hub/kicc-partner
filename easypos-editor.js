// The POS workspace keeps an unsaved item on the page. No data goes to device storage.
const node = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
};
function button(text, action, cls='') {
  const el = node('button', text, 'btn ' + cls);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}
const normal = text => text.normalize('NFC').replace(/\s/g,'').toLowerCase();
const money = price => price.toLocaleString('ko-KR') + '원';

export function categories(box, shop, initial, liveSearch, select) {
  const leaves = shop.categoryTree, all = new Map(), values = new Map();
  for (const parent of shop.categoryParents || []) all.set(parent.code, parent.name);
  for (const leaf of leaves) {
    all.set(leaf.code.slice(0,3), leaf.large);
    all.set(leaf.code.slice(0,6), leaf.medium);
    all.set(leaf.code, leaf.small);
    values.set(leaf.value, leaf);
  }
  const path = leaf => [leaf.large,leaf.medium,leaf.small].join(' › ');
  const active = values.get(initial);
  box.innerHTML = `<div class="ep-cat">
    <input type="search" placeholder="분류명 또는 코드 검색" aria-label="상품 분류 검색" autocomplete="off" maxlength="100">
    <div class="ep-cat-results" hidden></div>
    <div class="ep-levels"></div><small aria-live="polite"></small></div>`;
  const input = box.querySelector('input'), list = box.querySelector('.ep-cat-results');
  const levels = box.querySelector('.ep-levels'), hint = box.querySelector('small');
  let selected = active?.code || '';
  function paint() {
    let scope = '', empty = false;
    levels.replaceChildren();
    for (const [index,label] of ['대분류','중분류','소분류'].entries()) {
      const depth = (index+1)*3;
      const wrap = node('label',label), picker = node('select');
      picker.setAttribute('aria-label',label);
      const ready = scope.length === depth-3;
      const options = ready ? [...all].filter(([key]) => key.length === depth && key.startsWith(scope)) : [];
      if (ready && !options.length) empty = true;
      picker.add(new Option(!ready ? '선택' : !options.length ? '없음' : '전체 ('+options.length+')', ''));
      const names = new Set(), duplicates = new Set();
      for (const [,name] of options) {
        if (names.has(name)) duplicates.add(name);
        names.add(name);
      }
      for (const [code,name] of options) {
        picker.add(new Option(name + (duplicates.has(name) ? ' · '+code.slice(-3) : ''),code));
      }
      const match = options.find(([code]) => selected.startsWith(code));
      // Choosing a parent with a single child requires no further tapping.
      scope = match?.[0] || (options.length===1 ? options[0][0] : '');
      picker.value = scope;
      picker.disabled = !options.length;
      const parent = selected.slice(0,depth-3);
      picker.onchange = () => {
        selected = picker.value || parent;
        input.value = '';
        list.hidden = true;
        paint();
      };
      wrap.append(picker);
      levels.append(wrap);
      if (scope && selected.length < scope.length) selected = scope;
    }
    const leaf = leaves.find(c => c.code === scope);
    selected = leaf?.code || selected;
    hint.textContent = leaf ? path(leaf) + ' · ' + leaf.code :
      empty ? '이 분류에 등록 가능한 하위 분류가 없습니다.' : '전체 소분류 ' + leaves.length + '개 · 이름으로 바로 찾을 수 있습니다.';
    select(leaf?.value || '');
  }
  function search() {
    const q = normal(input.value);
    list.hidden = !q;
    list.replaceChildren();
    if (!q) return;
    const found = leaves.filter(c => normal([c.large,c.medium,c.small,c.code].join(' ')).includes(q));
    if (!found.length) list.textContent = '일치하는 분류가 없습니다.';
    for (const leaf of found) {
      const b = button('', () => {
        selected = leaf.code;
        input.value = '';
        list.hidden = true;
        paint();
        levels.lastElementChild?.querySelector('select')?.focus({preventScroll:true});
      });
      b.append(node('strong',leaf.small),node('small',leaf.large+' › '+leaf.medium+' · '+leaf.code));
      list.append(b);
    }
  }
  liveSearch(input,search);
  input.addEventListener('keydown',e => {
    if (e.key === 'Escape') { input.value = ''; search(); }
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (list.childElementCount === 1) list.firstChild.click();
    }
  });
  paint();
  return value => values.has(value) ? path(values.get(value)) : '';
}

// Pointer capture works for fingers, pens and mice. Tapping two cells is
// equivalent and remains accessible to keyboard and switch-control users.
export function dragGrid(grid, movable, drop) {
  let drag, blockClick = false;
  const slot = el => el?.closest('button');
  const number = el => Array.prototype.indexOf.call(grid.children,el)+1;
  function reset() {
    if (!drag) return;
    drag.from.classList.remove('ep-lift');
    drag.over?.classList.remove('ep-over-cell');
    drag.ghost?.remove();
    drag = null;
  }
  grid.addEventListener('click', e => {
    if (blockClick) { e.stopImmediatePropagation(); e.preventDefault(); blockClick=false; }
  },true);
  // A quick drag can start a browser fling and consume the next tap on
  // the preview. Only claim moves after a movable key has actually lifted.
  grid.addEventListener('touchmove', e => {
    if (drag?.ghost && e.cancelable && e.touches.length === 1) e.preventDefault();
  }, {passive:false});
  grid.addEventListener('pointerdown', e => {
    blockClick = false;
    const from = slot(e.target);
    if (!e.isPrimary || e.button !== 0 || !from || !number(from) || !movable(number(from))) return;
    reset();
    drag = {id:e.pointerId,from,x:e.clientX,y:e.clientY};
    from.setPointerCapture(e.pointerId);
  });
  grid.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<7) return;
      drag.from.classList.add('ep-lift');
      drag.ghost = node('div',drag.from.innerText,'ep-drag-ghost');
      drag.ghost.setAttribute('aria-hidden','true');
      grid.parentElement.append(drag.ghost);
    }
    e.preventDefault();
    drag.ghost.style.transform='translate3d('+e.clientX+'px,'+e.clientY+'px,0) translate(-50%,-120%)';
    const rect = grid.getBoundingClientRect();
    if (e.clientX < rect.left+25) grid.scrollLeft-=14;
    if (e.clientX > rect.right-25) grid.scrollLeft+=14;
    if (e.clientY < 90) window.scrollBy(0,-12);
    if (e.clientY > innerHeight-65) window.scrollBy(0,12);
    drag.over?.classList.remove('ep-over-cell');
    const over = slot(document.elementFromPoint(e.clientX,e.clientY));
    drag.over = over && number(over) && !over.disabled && over !== drag.from ? over : null;
    drag.over?.classList.add('ep-over-cell');
  });
  grid.addEventListener('pointerup',e => {
    if (!drag || e.pointerId !== drag.id) return;
    const from = number(drag.from), to = number(slot(document.elementFromPoint(e.clientX,e.clientY)));
    const moved = !!drag.ghost;
    reset();
    if (!moved) return;
    blockClick = true;
    setTimeout(() => { blockClick=false; },350);
    if (from && to && from!==to && !grid.children[to-1].disabled && movable(from)) drop(from,to);
  });
  for (const event of ['pointercancel','lostpointercapture']) grid.addEventListener(event,reset);
  grid.addEventListener('contextmenu',e => { if (drag) e.preventDefault(); });
}

// Registration and editing share a single store session, never a pending write.
// Refreshing an MST124 catalog invalidates the other view's empty-cell preview.
export function mount({form,target,liveSearch,why,boardColumns,read,save,stop,editingAllowed,reset,loadKeys,activeGroup}) {
  const tabs = node('div',null,'ep-pos-tabs');
  const panel = node('section',null,'ep-key-manager');
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','매장 작업');
  const register = button('상품 등록', () => change(false));
  const manage = button('터치키 관리', () => change(true));
  tabs.append(register,manage);
  register.setAttribute('aria-pressed','true');
  manage.setAttribute('aria-pressed','false');
  panel.hidden = true;
  panel.innerHTML = `<div class="ep-manage-head">
    <h3>터치키 배치</h3><button type="button" class="btn small" data-refresh>새로고침</button>
    </div><div class="ep-chips" data-groups role="group" aria-label="편집할 터치키 분류"></div>
    <div class="ep-manage-body"><div class="ep-map">
    <div class="ep-board-head"><small data-count-keys></small><select aria-label="편집할 쪽" hidden></select></div>
    <div class="ep-grid" aria-label="터치키 편집판"></div></div>
    <div class="ep-action-box">
    <p class="ep-hint" data-msg aria-live="polite"></p>
    <div data-choices></div></div></div>`;
  form.before(tabs,panel);
  const get = s => panel.querySelector(s);
  const msg = get('[data-msg]'), grid = get('.ep-grid'), choices = get('[data-choices]');
  const groups = get('[data-groups]'), refresh = get('[data-refresh]'), count = get('[data-count-keys]');
  const pages = get('select');
  let group, board, origin = 0, epoch = 0, pending = false, writing = false;
  const valid = id => id === epoch && panel.isConnected && !panel.hidden;
  const name = n => board.names[n-1] || board.codes[n-1] || '사용 중';
  const occupied = n => board.used[n-1];
  const movable = n => board && !pending && !writing && board.editable[n-1] && occupied(n);
  const say = (text, error = false) => {
    msg.textContent = text;
    msg.classList.toggle('ep-over',error);
  };
  function change(editing) {
    if (writing || !editingAllowed() || editing === form.hidden) return;
    if (pending && !confirm('저장하지 않은 터치키 변경을 취소할까요?')) return;
    if (editing) group = activeGroup() || group;
    ++epoch;
    reset();
    register.setAttribute('aria-pressed', String(!editing));
    manage.setAttribute('aria-pressed', String(editing));
    panel.hidden = !editing;
    form.hidden = editing;
    if (editing) load(true,0);
    else { clearBoard(); loadKeys(); }
    tabs.scrollIntoView({block:'nearest'});
  }
  function clearBoard() {
    board = null;
    origin = 0;
    pending = false;
    grid.replaceChildren();
    choices.replaceChildren();
    pages.hidden = true;
    pages.disabled = groups.inert = refresh.disabled = grid.inert = false;
    count.textContent = '';
  }
  function renderGroups(names) {
    groups.replaceChildren(...names.map(g => {
      const b = button(g, () => { group=g; load(false,0); });
      b.setAttribute('aria-pressed',String(g===group));
      return b;
    }));
  }
  async function load(full, page, notice='') {
    const id = ++epoch;
    clearBoard();
    refresh.disabled = true;
    say('이지포스에서 터치키판을 불러오고 있습니다…');
    if (full) {
      groups.replaceChildren();
      const result = await read({op:'direct_groups'});
      if (!valid(id)) return;
      if (!result.ok || !result.groups?.length) {
        refresh.disabled = false;
        return say(result.ok ? '이 매장에서 편집할 수 있는 분류가 없습니다.' : why(result),true);
      }
      if (!result.groups.includes(group)) group = result.groups[0];
      renderGroups(result.groups);
    }
    for (const b of groups.children) b.setAttribute('aria-pressed',String(b.textContent === group));
    const data = await read({op:'direct_grid',group,page});
    if (!valid(id)) return;
    refresh.disabled = false;
    if (!data.ok) return say(why(data),true);
    if (!boardColumns(data) || !Number.isInteger(data.page) || !Number.isInteger(data.count) ||
        data.page < 1 || data.page > data.count || data.count > 99 || (page && page!==data.page) ||
        typeof data.version !== 'string' || !data.version ||
        ![data.names,data.editable,data.codes].every(a => Array.isArray(a) && a.length === data.used.length)) {
      return say('터치키판의 위치나 권한을 확인할 수 없습니다. 새로고침해 주세요.',true);
    }
    board = data;
    pages.replaceChildren(...Array.from({length:board.count},(_,i)=>new Option((i+1)+'쪽', String(i+1))));
    pages.value = String(board.page);
    pages.hidden = board.count <= 1;
    count.textContent = board.page+'쪽 · 빈칸 '+board.used.filter(v=>!v).length+'개' +
      (board.canEdit ? ' · 끌기 또는 두 칸 선택' : '');
    grid.style.gridTemplateColumns='repeat('+board.columns+',minmax(44px,1fr))';
    grid.replaceChildren(...board.used.map((has,index) => {
      const n = index+1, b = button('',()=>choose(n));
      const title = has ? name(n) : '빈칸';
      b.setAttribute('aria-label',n+'번 '+title+(has && !movable(n) ? ' · 편집 제한' : ''));
      b.title = title + (has && !movable(n) ? ' · 편집 제한' : '');
      b.append(node('span',String(n)),node('strong',has ? title : '＋'));
      b.classList.toggle('ep-filled',has);
      b.classList.toggle('ep-movable',!!movable(n));
      b.disabled = !board.canEdit || (has && !movable(n));
      return b;
    }));
    grid.scrollLeft = 0;
    idle(notice);
  }
  function highlight(from, to=0) {
    for (const [i,el] of Array.from(grid.children).entries()) {
      el.setAttribute('aria-pressed',String(i+1===from));
      el.classList.toggle('ep-to',i+1===to);
    }
  }
  function idle(notice='') {
    origin = 0;
    pending = false;
    pages.disabled = groups.inert = refresh.disabled = grid.inert = false;
    choices.replaceChildren();
    highlight(0);
    say(notice || (board.canEdit ? '상품을 끌어 옮기거나 두 칸을 차례로 누르세요. 빈칸을 누르면 기존 상품을 넣을 수 있습니다.' :
      '이 터치키판은 조회만 가능합니다.'));
  }
  function choose(n) {
    if (!board || pending || writing || !board.canEdit) return;
    if (origin===n) return idle();
    if (origin && occupied(origin)) return move(origin,n);
    origin=n;
    highlight(n);
    choices.replaceChildren();
    if (!occupied(n)) return findProduct(n);
    if (!movable(n)) return idle();
    say(n+'번 '+ name(n)+' · 옮길 빈칸이나 맞바꿀 상품을 누르세요.');
    choices.append(button('선택 취소',()=>idle()));
    if (board.canRemove) choices.append(button('키 빼기',()=>preview('remove',n),'ep-remove-key'));
  }
  function move(from,to) {
    if (from===to || !movable(from) || (occupied(to) && !movable(to))) return;
    preview(occupied(to) ? 'swap' : 'move', from, to);
  }
  function findProduct(n) {
    say(n+'번 빈칸에 넣을 상품을 찾으세요.');
    const row = node('div',null,'ep-line'), input = node('input'), info = node('small');
    const results = node('div',null,'ep-cat-results');
    input.type='search';
    input.maxLength=40;
    input.placeholder='기존 상품명 검색';
    input.setAttribute('aria-label','기존 상품명 검색');
    input.enterKeyHint='search';
    input.autocomplete='off';
    const find = button('검색',search,'primary');
    row.append(input,find);
    choices.append(row,info,results,button('선택 취소',()=>idle(),'small'));
    let seq=0;
    liveSearch(input,()=>{ ++seq; results.replaceChildren(); info.textContent=''; find.disabled=false; });
    input.addEventListener('keydown',e=>{
      if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); search(); }
    });
    input.focus();
    choices.closest('.ep-action-box').scrollIntoView({block:'nearest'});
    async function search() {
      if (find.disabled || !input.isConnected) return;
      const query = input.value.trim();
      if (!query || new TextEncoder().encode(query).length>40) {
        info.textContent='상품명 일부를 40바이트 이내로 입력하세요.';
        return;
      }
      const current = ++seq;
      find.disabled = true;
      info.textContent='상품을 찾고 있습니다…';
      results.replaceChildren();
      const answer = await read({op:'direct_touch_search',query});
      if (!input.isConnected || current!==seq || input.value.trim()!==query) return;
      find.disabled=false;
      if (!answer.ok || !Array.isArray(answer.products)) {
        info.textContent = answer.status==='query' ? '검색할 상품명을 확인하세요.' : '상품 조회를 마치지 못했습니다. 다시 검색하세요.';
        return;
      }
      info.textContent = !answer.products.length ? '추가할 수 있는 매장 상품이 없습니다.' :
        answer.more ? '일부 결과만 표시합니다. 이름을 더 입력해 보세요.' : answer.products.length+'개 상품';
      for (const item of answer.products) {
        const b = button('',()=>preview('add',n,0,item));
        const exists = board.codes.includes(item.code);
        b.disabled = exists;
        b.append(node('strong',item.name),node('small',item.code+' · '+money(item.price)+
          (item.used ? '' : ' · 미사용')+(exists ? ' · 이미 배치됨' : '')));
        results.append(b);
      }
    }
  }
  function preview(action,position,to=0,item=null) {
    if (!board || pending || writing) return;
    pending = true;
    pages.disabled = groups.inert = refresh.disabled = grid.inert = true;
    highlight(position,to);
    const context = [target.shop+' ('+target.store+')', group, board.page+'쪽'].join(' · ');
    const desc = {move:'키 이동',swap:'두 키 맞바꾸기',remove:'키 빼기',add:'키 추가'}[action];
    const changes = node('div',null,'ep-key-preview');
    changes.append(node('small',context));
    function changeRow(n,before,after) {
      const row = node('div');
      row.append(node('strong',n+'번'),node('span',before),node('span','→'),node('b',after));
      changes.append(row);
    }
    if (to) {
      changeRow(position,name(position),occupied(to) ? name(to) : '빈칸');
      changeRow(to,occupied(to) ? name(to) : '빈칸',name(position));
    } else if (item) {
      changeRow(position,'빈칸',item.name);
      changes.append(node('small',item.code+' · '+money(item.price)+(item.used ? '' : ' · 미사용 상태 유지')));
    } else {
      changeRow(position,name(position),'빈칸');
      changes.append(node('small','상품은 남고 이 위치의 터치키만 빠집니다.'));
    }
    say('저장 전 확인 · ' + desc);
    const data = {op:'direct_touch_edit',group,page:board.page,version:board.version,action,position};
    if (to) data.to = to;
    if (item) data.code = item.code;
    const apply = button('변경 저장', async () => {
      if (writing || !pending || !apply.isConnected) return;
      writing=true;
      apply.disabled=true;
      say('기존 배치를 대조하고 있습니다…');
      const result = await save(data);
      if (!panel.isConnected) return;
      writing=false;
      if (result.ok===true && result.verified===true) {
        await load(true,data.page,desc+' 완료 · 이지포스에서 다시 확인했습니다.');
      } else if (['touch_stale','touch_invalid','product_changed','busy'].includes(result.status)) {
        clearBoard();
        groups.replaceChildren();
        say(result.status==='touch_stale' ? '배치가 바뀌어 저장하지 않았습니다. 새로고침 후 다시 선택하세요.' :
          '저장하지 않았습니다. 새로고침 후 상품과 위치를 다시 확인하세요.',true);
      } else {
        stop('터치키 저장 결과가 불확실해 연결을 종료했습니다. 다시 저장하기 전에 이지포스에서 배치를 확인하세요.');
      }
    },'primary');
    choices.replaceChildren(changes,button('취소',()=>idle()),apply);
    choices.closest('.ep-action-box').scrollIntoView({block:'nearest'});
    choices.querySelector('button')?.focus({preventScroll:true});
  }
  dragGrid(grid,movable,move);
  pages.onchange=()=>load(false,Number(pages.value));
  refresh.onclick=()=>load(true,board?.page || 0);
  return {close() { ++epoch; tabs.remove(); panel.remove(); }};
}
