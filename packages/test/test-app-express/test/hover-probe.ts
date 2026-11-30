import { createApiClient as axiosClient } from '../generated/axios-client';
import { createApiClient as fetchClient } from '../generated/fetch-client';
import { createApiClient as reactQueryClient } from '../generated/react-query-client';

// What `hovers.e2e-spec.ts` asks TypeScript the documentation of, as an editor shows it on hover.
export const fetchSearch = fetchClient().search;
export const axiosSearch = axiosClient().search;
const reactQuery = reactQueryClient();
export const reactQuerySearch = reactQuery.search;
export const reactQueryUseSearch = reactQuery.useSearch;
declare const body: Parameters<typeof fetchSearch>[0]['body'];
export const term = body.term;
export const fetchReceipt = fetchClient().receipt;
export const axiosReceipt = axiosClient().receipt;
export const reactQueryReceipt = reactQuery.receipt;
export const reactQueryUseReceipt = reactQuery.useReceipt;
export const reactQueryReceiptOptions = reactQuery.receipt.mutationOptions;
export const reactQuerySearchOptions = reactQuery.search.queryOptions;
