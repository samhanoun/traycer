import { ChevronRight, History } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useReadingWidthStyle } from "@/lib/layout-overrides";
import { useMotionEnabled } from "@/lib/animation/use-motion-enabled";
import { cn } from "@/lib/utils";

/** How long the fold takes to ease in: the `duration-300` below. */
export const OLD_HISTORY_FOLD_EASE_MS = 300;

const FOLD_EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

/**
 * The divider an old chat's conversation from before bots in tasks folds into
 * once the person writes again, drawn like the transcript's other markers: a
 * centred label between two rules in the reading column. It opens to the old
 * rows, drawn classic below it, and closes back over them.
 *
 * When it arrives while the chat is open (`easeIn`) the old rows are seen
 * folding into it: the last of them (`closing`) close shut above it while it
 * grows in where they were. Mounted at any other time it is simply there.
 */
export function OldHistoryFoldRow(props: {
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly easeIn: boolean;
  readonly messageCount: number | null;
  readonly closing: ReactNode;
}): ReactNode {
  const motionEnabled = useMotionEnabled();
  const readingWidth = useReadingWidthStyle();
  return (
    <div data-testid="old-history-fold" className="flex flex-col">
      {props.closing === null || !motionEnabled ? null : (
        <OldHistoryClosingRows>{props.closing}</OldHistoryClosingRows>
      )}
      <div
        className={cn(
          "grid grid-rows-[1fr]",
          motionEnabled &&
            props.easeIn &&
            "transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] starting:grid-rows-[0fr] starting:opacity-0 motion-reduce:transition-none",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div
            className={cn(
              "mx-auto box-content w-[calc(100%-2rem)] px-4 pt-3 pb-1",
              readingWidth.className,
            )}
            style={{ maxWidth: readingWidth.maxWidth }}
          >
            <Collapsible
              open={props.open}
              onOpenChange={props.onToggle}
              className="flex items-center gap-3"
            >
              <span aria-hidden className="h-px flex-1 bg-border/60" />
              <CollapsibleTrigger
                variant="quiet"
                className="group/old-history flex min-w-0 shrink items-center text-ui-xs pointer-coarse:min-h-11"
              >
                <History className="size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">
                  Earlier conversation
                  {props.messageCount === null ? null : (
                    <span className="text-muted-foreground/80">
                      <span aria-hidden> · </span>
                      <span className="sr-only">, </span>
                      {props.messageCount === 1
                        ? "1 message"
                        : `${String(props.messageCount)} messages`}
                    </span>
                  )}
                </span>
                <ChevronRight
                  className="-ml-1 size-3 shrink-0 transition-transform group-data-[state=open]/old-history:rotate-90"
                  aria-hidden
                />
              </CollapsibleTrigger>
              <span aria-hidden className="h-px flex-1 bg-border/60" />
            </Collapsible>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The old rows the reader was looking at, closing shut above the divider:
 * held at the height they stood at (at most a screen, the rows nearest the
 * divider), their box eases to nothing while they fade, so they slide into it.
 * One box changing height is what the list sees, as it sees a row grow.
 */
function OldHistoryClosingRows(props: {
  readonly children: ReactNode;
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null) return;
    const natural = node.scrollHeight;
    const start = Math.min(natural, window.innerHeight);
    const closing = node.animate(
      [
        { height: `${String(start)}px`, opacity: 1 },
        { height: "0px", opacity: 0 },
      ],
      {
        duration: OLD_HISTORY_FOLD_EASE_MS,
        easing: FOLD_EASE,
        fill: "forwards",
      },
    );
    // Scrolled once the box stands at its start height, so it has room to.
    node.scrollTop = natural - start;
    return () => {
      closing.cancel();
    };
  }, []);
  return (
    <div
      ref={ref}
      data-old-history-closing=""
      aria-hidden
      inert
      className="overflow-hidden"
    >
      {props.children}
    </div>
  );
}
