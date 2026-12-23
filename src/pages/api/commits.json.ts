import type { APIRoute } from 'astro';
import { COMMITS_HEADERS, fetchCommitsData, ICEBERG_DEFAULTS } from '../../utils/iceberg';

export const prerender = false;

// Edge cache for this route in the Workers Cache API (caches.default).
// Without it, every page load re-runs the whole chain: this route →
// iceberg worker → GitHub (a ~3.7 s miss when iceberg's cache has expired).
// Entry TTL follows the stored response's Cache-Control (s-maxage=3600).
// See docs/faster-iceberg-fetch.md.
export const GET: APIRoute = async ({ url }) => {
	const params = {
		username: url.searchParams.get('username') ?? ICEBERG_DEFAULTS.username,
		limit: url.searchParams.get('limit') ?? ICEBERG_DEFAULTS.limit,
		historyLimit: url.searchParams.get('history_limit') ?? ICEBERG_DEFAULTS.historyLimit,
	};

	if (!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(params.username) ||
		!/^([1-9]\d?|100)$/.test(params.limit) ||
		!/^([1-9]\d?|100)$/.test(params.historyLimit)) {
		return Response.json({ error: 'Invalid username or limits' }, { status: 400 });
	}

	try {
		// Fetch + edge-cache logic lives in utils/iceberg.ts so page renders can
		// reuse it to refresh the first-paint snapshot without blocking.
		const data = await fetchCommitsData(params);
		return new Response(JSON.stringify(data), { headers: { ...COMMITS_HEADERS } });
	} catch (error) {
		console.error('Failed to fetch commits:', error);
		return new Response(
			JSON.stringify({ error: 'Failed to fetch commits', commits: [], languages: [] }),
			{
				status: 500,
				headers: { 'Content-Type': 'application/json' }
			}
		);
	}
};
