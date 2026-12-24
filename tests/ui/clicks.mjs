// Playing the game through its buttons. Shared by the local and online browser tests.
export const button = (page, name) => page.getByRole("button", { name });
/** Choose a radio button by its group and label. */
export const pick = (page, group, option) => page.getByRole("group", { name: group }).getByRole("radio", { name: option }).check();
export const dialog = (page, name) => page.getByRole("dialog", { name });

export const returnTokens = async (page, discard) => {
  const sheet = dialog(page, /^Return/);
  for (const [gem, count] of Object.entries(discard)) {
    for (let i = 0; i < count; i += 1) await sheet.getByRole("button", { name: new RegExp(`^Return a ${gem}`) }).click();
  }
  await sheet.getByRole("button", { name: "Return and finish" }).click();
};

/** Perform an engine action the way a person would. */
export const perform = async (page, action) => {
  switch (action.type) {
    case "take_gems": {
      for (const [gem, count] of Object.entries(action.gems)) {
        for (let i = 0; i < count; i += 1) await page.locator(`[data-anchor="bank:${gem}"]`).click();
      }
      await button(page, /^Take \d$/).click();
      if (action.discard) await returnTokens(page, action.discard);
      break;
    }
    case "purchase_card":
      await page.locator(`[data-anchor="slot:${action.level}:${action.cardIndex}"] button`).click();
      await button(page, /^Buy/).click();
      break;
    case "purchase_reserved_card":
      await page.locator(".reserve li").nth(action.cardIndex).locator("button").click();
      await button(page, /^Buy/).click();
      break;
    case "reserve_card":
      await page.locator(`[data-anchor="slot:${action.level}:${action.cardIndex}"] button`).click();
      await button(page, /^Reserve/).last().click();
      if (action.discard) await returnTokens(page, action.discard);
      else if (await dialog(page, "Return 1 token").isVisible()) await button(page, "Skip the gold").click();
      break;
    case "reserve_deck":
      await page.locator(`[data-anchor="deck:${action.level}"]`).click();
      await page.locator("dialog").getByRole("button", { name: /^Reserve/ }).click();
      if (action.discard) await returnTokens(page, action.discard);
      break;
    case "select_noble":
      await page.locator(".noble-choice-button").nth(action.nobleIndex).click();
      break;
    case "end_turn":
      if (await button(page, "No moves: pass").isVisible()) await button(page, "No moves: pass").click();
      else {
        await button(page, "Menu").click();
        await button(page, "Pass this turn").click();
      }
      await dialog(page, "Pass this turn?").getByRole("button", { name: "Pass", exact: true }).click();
      break;
  }
};
