import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { getPublishedInstant, getUpdatedInstant } from "@utils/content-date";
import { getSortedPosts } from "@utils/content-utils";
import { isEncryptedPost } from "@utils/post-encryption";
import { getPostUrl } from "@utils/url-utils";
import { getGames } from "@utils/game-library";
import { reviewActivity } from "@utils/game-order";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";

import path from "node:path";
import { resolveAsset } from "@utils/asset-utils";

const parser = new MarkdownIt();

export interface FeedPostItem {
	id: string;
	title: string;
	link: string;
	pubDate: Date;
	updated: Date;
	description: string;
	contentHtml: string;
	category?: string;
	tags: string[];
	isEncrypted: boolean;
}

export function escapeXml(value: unknown): string {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

export function cdata(value: string): string {
	return `<![CDATA[${value.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

export function sanitizeMdxForFeed(raw: string): string {
	return raw
		.replace(/^import\s+[\s\S]*?['"][^'"]*['"];?\s*$/gm, "")
		.replace(
			/^export\s+(?:const|let|var|function|class|default)\s+[\s\S]*?;/gm,
			"",
		)
		.replace(/<[A-Z][A-Za-z0-9_]*(\s+[^>]*)?\/>/g, "")
		.replace(
			/<[A-Z][A-Za-z0-9_]*(\s+[^>]*)?>([\s\S]*?)<\/[A-Z][A-Za-z0-9_]*>/g,
			"$2",
		)
		.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
		.trim();
}

export function stripInvalidXmlChars(str: string): string {
	return str.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: https://www.w3.org/TR/xml/#charsets
		/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\uFDD0-\uFDEF\uFFFE\uFFFF]/g,
		"",
	);
}

async function renderFeedContent(raw: string, file: string | undefined, link: string, extra = ""): Promise<string> {
	const html = parser.render(stripInvalidXmlChars(raw)) + extra;
	const images = new Map<string, string>();
	const options = { allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]) };
	const clean = sanitizeHtml(html, {
		...options,
		transformTags: { img(tagName, attribs) {
			if (attribs.src) images.set(attribs.src, attribs.src);
			return { tagName, attribs };
		} },
	});
	if (!images.size) return clean;
	const dir = file ? path.relative(path.resolve("src"), path.dirname(path.resolve(file))) : "";
	await Promise.all([...images.keys()].map(async src => {
		const resolved = await resolveAsset(src, dir);
		images.set(src, new URL(resolved, link).href);
	}));
	return sanitizeHtml(clean, {
		...options,
		transformTags: { img(tagName, attribs) {
			return { tagName, attribs: { ...attribs, src: images.get(attribs.src) ?? attribs.src } };
		} },
	});
}

export async function getFeedPosts(site: URL): Promise<FeedPostItem[]> {
	const blog = await getSortedPosts();

	const posts = await Promise.all(blog.map(async (post) => {
		const postUrl = new URL(getPostUrl(post), site).href;
		const isEncrypted = isEncryptedPost(post.data);
		let contentHtml: string;

		if (isEncrypted) {
			const notice = i18n(I18nKey.postRssEncryptedNotice);
			contentHtml = `<p><em>🔒 ${notice}</em></p>`;
		} else {
			const isMdx = post.filePath?.endsWith(".mdx") || post.id.endsWith(".mdx");
			const rawContent =
				typeof post.body === "string" ? post.body : String(post.body || "");
			const contentToRender = isMdx
				? sanitizeMdxForFeed(rawContent) || post.data.description || ""
				: rawContent;
			contentHtml = await renderFeedContent(contentToRender, post.filePath, postUrl);
		}
		const pubDate = getPublishedInstant(post.data);
		const updated = getUpdatedInstant(post.data);

		return {
			id: post.id,
			title: isEncrypted ? `🔒 ${post.data.title}` : post.data.title,
			link: postUrl,
			pubDate,
			updated,
			description:
				isEncrypted && post.data.hideHomeContent
					? i18n(I18nKey.postEncryptedSummary)
					: post.data.description || "",
			contentHtml,
			category: post.data.category || undefined,
			tags: post.data.tags || [],
			isEncrypted,
		};
	}));
	const reviews: FeedPostItem[] = [];
	for (const game of await getGames()) {
		const updated = reviewActivity(game);
		if (!updated) continue;
		const link = new URL("games/" + game.id + "/", site).href;
		const source = game.data.steamReviewUrl;
		const sourceLink = source ? '<p><a href="' + escapeXml(source) + '">' + escapeXml(i18n(I18nKey.gamesReviewSource)) + '</a></p>' : "";
		reviews.push({
			id: "games/" + game.id, title: game.data.title, link,
			pubDate: updated, updated, description: game.data.summary || "",
			contentHtml: await renderFeedContent(game.body || "", game.filePath, link, sourceLink),
			category: i18n(I18nKey.gamesReviews), tags: game.data.tags, isEncrypted: false,
		});
	}
	return [...posts, ...reviews].sort((a,b) => b.pubDate.getTime() - a.pubDate.getTime());
}

export interface BuildAtomXmlOptions {
	title: string;
	subtitle: string;
	lang: string;
	author: string;
	siteUrl: string;
	feedUrl: string;
	items: FeedPostItem[];
}

export function buildAtomXml({
	title,
	subtitle,
	lang,
	author,
	siteUrl,
	feedUrl,
	items,
}: BuildAtomXmlOptions): string {
	const latestUpdated = items.reduce(
		(latest, item) => (item.updated > latest ? item.updated : latest),
		new Date(0),
	);

	const entries = items
		.map(
			(item) => `  <entry>
    <title>${escapeXml(item.title)}</title>
    <link href="${escapeXml(item.link)}" rel="alternate" type="text/html"/>
    <id>${escapeXml(item.link)}</id>
    <published>${item.pubDate.toISOString()}</published>
    <updated>${item.updated.toISOString()}</updated>
    <summary>${escapeXml(item.description)}</summary>
    <content type="html">${cdata(item.contentHtml)}</content>
    <author><name>${escapeXml(author)}</name></author>${
			item.category
				? `
    <category term="${escapeXml(item.category)}"/>`
				: ""
		}
  </entry>`,
		)
		.join("\n");

	return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(lang)}">
  <title>${escapeXml(title)}</title>
  <subtitle>${escapeXml(subtitle)}</subtitle>
  <link href="${escapeXml(siteUrl)}" rel="alternate" type="text/html"/>
  <link href="${escapeXml(feedUrl)}" rel="self" type="application/atom+xml"/>
  <id>${escapeXml(siteUrl)}</id>
  <updated>${latestUpdated.toISOString()}</updated>
${entries}
</feed>
`;
}
