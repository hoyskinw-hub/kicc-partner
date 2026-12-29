// 총관리자 미리보기 전용. 본사 순위표의 기존 읽기 권한(RLS)만 쓴다.
// 대리점 화면은 계속 my_connect_daily를 호출하며 이 경로로 대리점 코드를 받지 않는다.
const installed = base => new Date(Date.parse(base) - 86400000).toISOString().slice(0, 10);
const monthOf = day => day.slice(0, 7) + '-01';

function unique(rows, name) {
  const matches = Array.isArray(rows) ? rows.filter(r => r?.n === name) : [];
  return matches.length === 1 ? matches[0] : null;
}

function dailyQty(rows, name, member) {
  const row = unique(rows, name);
  if (!row || (!member && 'of' in row)) return null;
  const d = member ? unique(row.of, member)?.d : row.d;
  return ['number', 'string'].includes(typeof d) && /^[0-9]{1,9}$/.test(d) ? Number(d) : null;
}

async function read(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export function createPreviewDaily(sb, groups) {
  // 같은 매핑 시점의 대리점을 비교할 때 한 달치만 재사용한다. 탭을 벗어나면 폐기한다.
  let cached;
  return async function load(code, name, preferred) {
    if (!code || !name?.trim()) return null;
    const mappings = await read(sb.from('connect_rank_map').select('agency_code,auto,updated_at').eq('rank_name', name));
    const mapping = mappings.find(m => m.agency_code === code && m.auto === false);
    if (!mapping?.updated_at) return null;
    const group = groups.find(g => g.name === name);
    const member = group?.members[group.codes.indexOf(code)];
    if (group ? !member : mappings.length !== 1) return null;

    // v63과 동일하게 연결 확정 전 수신분과 과거 자료의 재업로드를 제외한다.
    const since = mapping.updated_at;
    const firstBase = new Date(Date.parse(since) + 9*3600000).toISOString().slice(0, 10);
    const history = cols => sb.from('connect_ranks').select(cols)
      .gte('base_date', firstBase).gte('uploaded_at', since);
    const edge = ascending => read(history('base_date').order('base_date', {ascending}).limit(1).maybeSingle());
    const [first, last] = await Promise.all([edge(true), edge(false)]);
    if (!first || !last) return null;
    const first_day = installed(first.base_date), last_day = installed(last.base_date);
    const month = preferred && preferred >= monthOf(first_day) && preferred <= last_day
      ? preferred : monthOf(last_day);
    const next = new Date(month);
    next.setUTCMonth(next.getUTCMonth() + 1);
    // 12월 설치는 12월 2일~1월 1일 수신분이다. 누계에서 일간 수량을 추정하지 않는다.
    const key = [since, month, last_day].join('/');
    if (cached?.key !== key) {
      cached = {key, rows:read(history('base_date,rows').gt('base_date', month).lte('base_date', next.toISOString().slice(0,10)))};
    }
    const request = cached;
    try {
      const days = (await request.rows).map(r => ({day:installed(r.base_date), qty:dailyQty(r.rows, name, member)}));
      return {first_day, last_day, month, days};
    } catch (e) {
      if (cached === request) cached = null;
      throw e;
    }
  };
}
