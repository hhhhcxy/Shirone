import { expect, test } from "@playwright/test";

test("mobile search takes focus and Escape restores it", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const trigger = page.locator("#search-switch");
	const input = page.locator("#search-panel input");
	await expect(input).toBeHidden();
	await trigger.click();
	await expect(input).toBeFocused();
	await input.fill("Shirone");
	await page.keyboard.press("Escape");
	await expect(input).toBeHidden();
	await expect(trigger).toBeFocused();
});

test("closed settings stay out of keyboard navigation", async ({ page }) => {
	await page.goto("/");
	const trigger = page.locator("#display-settings-switch");
	const panel = page.locator("#display-setting");
	await expect(panel).toBeAttached();
	await expect(panel).toBeHidden();
	await trigger.click();
	await expect(panel).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(trigger).toBeFocused();
	await expect(panel).toBeHidden();
	await page.keyboard.press("Tab");
	await page.keyboard.press("Tab");
	expect(await panel.evaluate(node => node.contains(document.activeElement))).toBe(false);
});
