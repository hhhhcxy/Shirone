<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import SearchPanel from "@components/atoms/blog/SearchPanel.svelte";
import SearchBar from "@components/molecules/SearchBar.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { url } from "@utils/url-utils.ts";
import { onDestroy } from "svelte";
import type { SearchResult } from "@/global";

let keywordDesktop = "";
let keywordMobile = "";
let result: SearchResult[] = [];
let status = "";
let timer: ReturnType<typeof setTimeout>;
let latestRequest = 0;
let titleIndex: Promise<SearchResult[]> | undefined;
const normalize = (value: string) => value.normalize("NFKC").replace(/[\u200b\u00ad]/g, "").toLowerCase();
function loadTitles(): Promise<SearchResult[]> {
	return titleIndex ??= fetch(url("/search-titles.json")).then(async response => {
		if (!response.ok) throw new Error("Search titles unavailable");
		return await response.json() as SearchResult[];
	}).catch(() => { titleIndex = undefined; return []; });
}

$: panelResults = result.map((r) => ({
	url: r.url,
	title: r.meta.title,
	excerpt: r.excerpt,
}));

const fakeResult: SearchResult[] = [
	{
		url: url("/"),
		meta: {
			title: "This Is a Fake Search Result",
		},
		excerpt:
			"Because the search cannot work in the <mark>dev</mark> environment.",
	},
	{
		url: url("/"),
		meta: {
			title: "If You Want to Test the Search",
		},
		excerpt: "Try running <mark>npm build && npm preview</mark> instead.",
	},
];

const togglePanel = () => {
	const panel = document.getElementById("search-panel");
	if (!panel) return;
	if (!panel.classList.toggle("float-panel-closed")) {
		panel.querySelector("input")?.focus({ preventScroll: true });
		queueSearch(keywordMobile, false);
	}
};

const setPanelVisibility = (show: boolean, isDesktop: boolean): void => {
	const panel = document.getElementById("search-panel");
	if (!panel || !isDesktop) return;

	if (show) {
		panel.classList.remove("float-panel-closed");
	} else {
		panel.classList.add("float-panel-closed");
	}
};

function queueSearch(keyword: string, desktop: boolean): void {
	clearTimeout(timer);
	const request = ++latestRequest;
	keyword = keyword.trim();
	result = [];
	status = keyword ? i18n(I18nKey.searchLoading) : "";
	setPanelVisibility(Boolean(keyword), desktop);
	if (keyword) timer = setTimeout(() => search(keyword, request), 150);
}

const search = async (keyword: string, request: number): Promise<void> => {
	try {
		let searchResults: SearchResult[] = [];
		if (import.meta.env.PROD) {
			if (
				!window.pagefind &&
				typeof (
					window as unknown as { __loadPagefind?: () => Promise<unknown> }
				).__loadPagefind === "function"
			) {
				await (
					window as unknown as { __loadPagefind: () => Promise<unknown> }
				).__loadPagefind();
			}
			if (request !== latestRequest) return;
			if (window.pagefind?.search) {
				const [response, titles] = await Promise.all([window.pagefind.search(keyword), loadTitles()]);
				const query = normalize(keyword);
				searchResults = await Promise.all(
					response.results.map((item) => item.data()),
				);
				const matches = titles.filter(item => normalize(item.meta.title).includes(query));
				const titleUrls = new Set(matches.map(item => item.url));
				searchResults = [...matches.sort((a,b) => Number(normalize(b.meta.title) === query) - Number(normalize(a.meta.title) === query)),
					...searchResults.filter(item => !titleUrls.has(item.url) &&
						(!/\p{Script=Han}/u.test(query) || normalize(item.content ?? "").includes(query)))];
			} else {
				throw new Error("Search index unavailable");
			}
		} else if (import.meta.env.DEV) {
			searchResults = fakeResult;
		}

		if (request !== latestRequest) return;
		result = searchResults;
		status = result.length ? "" : i18n(I18nKey.searchEmpty);
	} catch (error) {
		if (request !== latestRequest) return;
		console.error("Search error:", error);
		result = [];
		status = i18n(I18nKey.searchFailed);
	}
};

onDestroy(() => clearTimeout(timer));
$: queueSearch(keywordDesktop, true);
$: queueSearch(keywordMobile, false);
</script>

<!-- 桌面搜索：SearchBar 分子（40px 图标按钮，hover/点击展开成胶囊搜索条） -->
<SearchBar
    bind:value={keywordDesktop}
    id="search-input-desktop"
    name="search-desktop"
    placeholder={i18n(I18nKey.search)}
    onfocus={() => queueSearch(keywordDesktop, true)}
    oncollapse={() => {
        if (!document.activeElement?.closest("#search-panel")) setPanelVisibility(false, true);
    }}
/>

<!-- toggle btn for phone/tablet view -->
<IconButton
    icon="material-symbols:search"
    label={i18n(I18nKey.search)}
    id="search-switch"
    size="small"
    shape="round"
    onclick={togglePanel}
    class="lg:!hidden !w-10 !h-10 !text-[1.25rem]"
/>

<!-- search panel（blog/SearchPanel 原子；开合由调用方 classList 控制，与 DisplaySettings 同款） -->
<SearchPanel
    id="search-panel"
    class="float-panel float-panel-closed absolute md:w-[30rem] top-20 left-4 md:left-[unset] right-4"
    bind:query={keywordMobile}
    results={panelResults}
    {status}
    placeholder={i18n(I18nKey.search)}
    hideInputOnDesktop
/>
