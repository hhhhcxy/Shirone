import { getSortedPosts } from "@utils/content-utils";
import { getGames } from "@utils/game-library";
import { getPostUrl, url } from "@utils/url-utils";

export async function GET(): Promise<Response> {
	const [posts, games] = await Promise.all([getSortedPosts(), getGames()]);
	const titles = [
		...posts.map(post => ({ url: getPostUrl(post), meta: { title: post.data.title }, excerpt: "" })),
		...games.map(game => ({ url: url("/games/" + game.id + "/"), meta: { title: game.data.title }, excerpt: "" })),
	];
	return Response.json(titles);
}
