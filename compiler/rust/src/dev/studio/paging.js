// Only pages with non-default server paging import this adapter. The table
// owns request cancellation, retry, cursor history and page size changes.
export function createPager({paging,pageKey,sizeKey,total,hasMore,nextCursor,previousCursor}) {
  const tokens = paging === 'cursor';
  const position = ({cursor,page}) => hasMore ? Number(cursor || 1) : page;
  return {
    pagination:tokens && !sizeKey ? {mode:'cursor',pageSize:Number.MAX_SAFE_INTEGER,pageSizes:[]} :
      {pageSize:10,mode:tokens || hasMore ? 'cursor' : 'page'},
    query(query,state) {
      const {cursor,pageSize} = state;
      const page = position(state);
      if (tokens) {
        if (cursor !== undefined) query[pageKey] = cursor;
      } else {
        query[pageKey] = paging === 'offset' ? (page-1)*pageSize : paging === 'zero' ? page-1 : page;
      }
      if (sizeKey) query[sizeKey] = pageSize;
    },
    result(data,rows,state,read) {
      if (hasMore) {
        const more = read(data,hasMore);
        if (typeof more !== 'boolean') throw new Error('分页标识无效');
        return {rows,nextCursor:more ? String(position(state)+1) : undefined};
      }
      if (tokens) {
        const next = read(data,nextCursor,true);
        if (state.cursor !== undefined && next === state.cursor) throw new Error('下一页游标未更新');
        return {rows,nextCursor:next,previousCursor:previousCursor ? read(data,previousCursor,true) : undefined};
      }
      return {rows,total:read(data,total)};
    }
  };
}
