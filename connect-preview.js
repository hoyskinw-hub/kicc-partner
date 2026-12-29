// 본사 전용. 월이 바뀌거나 대리점이 이관되면 DB에서 현재 담당자를 다시 확인한다.
// 클라이언트에는 한 코드의 날짜·수량만 내려오고 이 화면에서는 조회 월만 기억한다.
export function createPreviewDaily(sb) {
  let month = null;
  return async (element, code, requested) => {
    const result = await sb.rpc('preview_connect_daily', {
      p_agency_code:code, p_month:requested || month
    });
    if (element.isConnected && !result.error && result.data) month = result.data.month;
    return result;
  };
}
