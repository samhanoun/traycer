import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

import { fixture, nextFrames } from "./support/fixtures.ts";

// A bubble's line (its time and actions) never covers what follows the bubble
// (fixture `src/__tests__/browser/courier-bubble-line-room.tsx`: the real list
// under the bubble view's skin, one conversation holding each kind of item a
// bubble can be followed by). A bot's bubble whose time is hidden at rest
// opens its line over the room under it and the 8px gap after, so on hover or
// focus the line's box ends where the next item's begins, and no row moves. On
// a phone the line instead grows in place on a tap, pushing what follows down.
// Boxes and real input, so a real browser.

declare global {
  interface Window {
    __courierBubbleLineRoom?: {
      readonly ready: true;
      readonly setTheme: (mode: "light" | "dark") => void;
    };
  }
}

interface Box {
  readonly top: number;
  readonly bottom: number;
}

interface BubbleCase {
  readonly name: string;
  /** The words the bubble opens with, which no other bubble shares. */
  readonly text: string;
  /** What is drawn right after the bubble's own box. */
  readonly next: (page: Page) => Locator;
  /** Its time shows at rest, so its line takes room in the flow. */
  readonly timeAtRest: boolean;
}

const ANY_BUBBLE =
  '[data-courier-bubble], [data-user-message-display] > [tabindex="-1"]';

/** A bot's bubble or a person's, found by its opening words. */
function bubbleBox(page: Page, text: string): Locator {
  return page.locator(ANY_BUBBLE).filter({ hasText: text });
}

function nextBubble(text: string): (page: Page) => Locator {
  return (page) => bubbleBox(page, text);
}

const CASES: ReadonlyArray<BubbleCase> = [
  {
    name: "bot bubble, then an answered question of the same turn",
    text: "Answered:",
    next: (page) => page.getByTestId("courier-answered-question"),
    timeAtRest: false,
  },
  {
    name: "bot bubble, then a decided approval of the same turn",
    text: "Approved:",
    next: (page) => page.locator("[data-activity-group]"),
    timeAtRest: false,
  },
  {
    name: "bot bubble, then the next bubble of the same turn",
    text: "Pair first:",
    next: nextBubble("Pair second:"),
    timeAtRest: false,
  },
  {
    name: "bot bubble ending its row, then another bot row of the run",
    text: "Pair second:",
    next: nextBubble("Next bot:"),
    timeAtRest: false,
  },
  {
    name: "bot bubble ending its row, then the run's last bubble",
    text: "Next bot:",
    next: nextBubble("Last bot:"),
    timeAtRest: false,
  },
  {
    name: "the run's last bubble, its time at rest, then a person's bubble",
    text: "Last bot:",
    next: nextBubble("Person four:"),
    timeAtRest: true,
  },
  {
    name: "person's bubble, then the bot's row",
    text: "Person one:",
    next: nextBubble("Answered:"),
    timeAtRest: false,
  },
  {
    name: "person's bubble, then their next bubble",
    text: "Person four:",
    next: nextBubble("Person five:"),
    timeAtRest: false,
  },
  {
    name: "person's bubble, then a day label",
    text: "Person six:",
    next: (page) =>
      page.locator('[data-message-id="message-12"] > span').first(),
    timeAtRest: false,
  },
];

const ANSWERED_CASE = CASES[0];

async function openFixture(page: Page): Promise<void> {
  await page.goto(fixture("courier-bubble-line-room"));
  await page.waitForFunction(
    () => window.__courierBubbleLineRoom?.ready === true,
  );
  await expect(page.locator("[data-courier-bubble]").first()).toBeVisible();
  await nextFrames(page, 10);
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`no layout box for ${locator.toString()}`);
  return { top: box.y, bottom: box.y + box.height };
}

/** Every drawn row's top and height, by its key. */
async function rowBoxes(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const boxes: Record<string, string> = {};
    for (const row of document.querySelectorAll("[data-row-key]")) {
      const { top, height } = row.getBoundingClientRect();
      boxes[row.getAttribute("data-row-key") ?? ""] =
        `${String(top)}+${String(height)}`;
    }
    return boxes;
  });
}

interface Subject {
  readonly bubble: Locator;
  readonly group: Locator;
  readonly line: Locator;
  readonly actions: Locator;
  readonly next: Locator;
}

async function subjectOf(page: Page, bubbleCase: BubbleCase): Promise<Subject> {
  // The group is the bubble's own element for a person's message, so the
  // bubble is found inside it, not by a selector that names its parent.
  const group = page
    .locator(".group\\/courier-bubble")
    .filter({ hasText: bubbleCase.text });
  const bubble = group
    .locator('[data-courier-bubble], [tabindex="-1"]')
    .first();
  const next = bubbleCase.next(page);
  // The list opens at its end, where a narrow screen holds only the last rows.
  await expect
    .poll(async () => {
      if ((await group.count()) > 0) return true;
      await page
        .getByTestId("chat-messages-scroll")
        .evaluate((el) => el.scrollTo({ top: 0 }));
      return false;
    })
    .toBe(true);
  await bubble.scrollIntoViewIfNeeded();
  await expect(next).toBeVisible();
  // Rows that mounted on the way settle their heights before the reading.
  await expect
    .poll(async () => {
      const before = await boxOf(next);
      await nextFrames(page, 20);
      return before.top === (await boxOf(next)).top;
    })
    .toBe(true);
  return {
    bubble,
    group,
    line: group.getByTestId("courier-bubble-line"),
    actions: group.getByTestId("courier-bubble-actions"),
    next,
  };
}

/** The distance from the bubble's bottom edge to the next item's top. */
async function roomUnder(subject: Subject): Promise<number> {
  const bubble = await boxOf(subject.bubble);
  const next = await boxOf(subject.next);
  return next.top - bubble.bottom;
}

/** The actions have faded in: the line is what the reader sees. */
async function expectActionsShown(actions: Locator): Promise<void> {
  await expect
    .poll(() => actions.evaluate((el) => getComputedStyle(el).opacity))
    .toBe("1");
}

async function expectLineAboveNext(subject: Subject): Promise<void> {
  const line = await boxOf(subject.line);
  const next = await boxOf(subject.next);
  expect(line.bottom).toBeLessThanOrEqual(next.top + 0.01);
}

async function picture(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  const shot = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path: shot });
  await testInfo.attach(name, { path: shot, contentType: "image/png" });
}

async function setTheme(page: Page, mode: "light" | "dark"): Promise<void> {
  await page.evaluate(
    (next) => window.__courierBubbleLineRoom?.setTheme(next),
    mode,
  );
  await expect(page.locator("html")).toHaveClass(
    mode === "dark" ? /\bdark\b/ : /\blight\b/,
  );
  await nextFrames(page, 4);
}

test.describe("desktop 1000x900", () => {
  test.use({ viewport: { width: 1000, height: 900 } });

  for (const bubbleCase of CASES) {
    test(`hover: ${bubbleCase.name}`, async ({ page }) => {
      await openFixture(page);
      const subject = await subjectOf(page, bubbleCase);
      // A line hidden at rest lies over the flow; one with its time at rest is in it.
      await expect(subject.line).toHaveCSS(
        "position",
        bubbleCase.timeAtRest ? "static" : "absolute",
      );
      const rowsBefore = await rowBoxes(page);

      await subject.bubble.hover();
      await expectActionsShown(subject.actions);
      await nextFrames(page, 4);

      await expectLineAboveNext(subject);
      expect(await rowBoxes(page)).toEqual(rowsBefore);
    });
  }

  test("keyboard focus: a line hidden at rest opens without covering the answered question", async ({
    page,
  }) => {
    await openFixture(page);
    const subject = await subjectOf(page, ANSWERED_CASE);
    const rowsBefore = await rowBoxes(page);

    await subject.group.getByRole("button", { name: "Reply" }).focus();
    await expectActionsShown(subject.actions);
    await nextFrames(page, 4);

    await expectLineAboveNext(subject);
    expect(await rowBoxes(page)).toEqual(rowsBefore);
  });

  for (const mode of ["light", "dark"] as const) {
    test(`${mode} theme: the line over the answered question's gap`, async ({
      page,
    }, testInfo) => {
      await openFixture(page);
      await setTheme(page, mode);
      const subject = await subjectOf(page, ANSWERED_CASE);

      await subject.bubble.hover();
      await expectActionsShown(subject.actions);
      await nextFrames(page, 4);

      await expectLineAboveNext(subject);
      await picture(page, testInfo, `after-desktop-${mode}`);
    });
  }
});

test.describe("phone 390x844", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  for (const bubbleCase of CASES) {
    test(`tap: ${bubbleCase.name}`, async ({ page }, testInfo) => {
      await openFixture(page);
      const subject = await subjectOf(page, bubbleCase);
      // The room between the bubble and what follows, which a list that keeps
      // the reader at its end cannot hide by scrolling.
      const roomBefore = await roomUnder(subject);

      await subject.bubble.tap();
      await expectActionsShown(subject.actions);
      await nextFrames(page, 4);

      await expectLineAboveNext(subject);
      // The line opens in place, so what follows it moves down for it.
      expect(await roomUnder(subject)).toBeGreaterThan(roomBefore);
      if (bubbleCase === ANSWERED_CASE) {
        await picture(page, testInfo, "after-phone-tap");
      }
    });
  }
});
