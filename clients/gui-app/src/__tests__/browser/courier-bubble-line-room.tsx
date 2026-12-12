import { useCallback, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { QueryClient } from "@tanstack/react-query";
import * as Y from "yjs";
import { deriveToolInputDetail } from "@traycer/protocol/host/agent/gui/tool-input-detail";
import { COURIER_PERSON_RECIPIENT } from "@traycer/protocol/host/courier/constants";
import type { SnapshotMetaEpic } from "@traycer/protocol/host/epic/snapshot-meta";
import { ChatMessages } from "@/components/chat/chat-messages";
import { makeMessageAt } from "@/components/chat/__tests__/chat-message-fixtures";
import { useSubagentDrillIn } from "@/components/chat/segments/subagent-open-as-chat";
import { CourierConversationScope } from "@/components/courier/courier-conversation-scope";
import { CourierSkinContext } from "@/components/courier/courier-skin-context";
import { chatProjection } from "@/components/layout/tabs/side-strip/__tests__/warm-epic-fixture";
import { TabHostContext } from "@/components/epic-canvas/hooks/use-tab-host-id";
import { EpicViewTabContext } from "@/components/epic-canvas/view-tab-context";
import { TileMinimapScope } from "@/components/epic-canvas/tile-minimap/tile-minimap-scope";
import {
  EpicSessionContext,
  handleHostIds,
} from "@/lib/registries/epic-session-registry";
import { encodeBase64 } from "@/stores/epics/open-epic/runtime/dirty-watermark";
import { useAuthStore } from "@/stores/auth/auth-store";
import { useSettingsStore } from "@/stores/settings/settings-store";
import type {
  ApprovalSegment,
  ChatMessage,
  InterviewSegment,
  ToolSegment,
} from "@/stores/composer/chat-store";
import { FixtureProviders } from "./chat-tree-fixture-providers";
import {
  createFixtureMessengerFactory,
  createFixtureRunnerHost,
  mountFixturePage,
  openFixtureSession,
} from "./chat-tree-fixture-session";
import { setInstanceLive } from "./chat-scroll-model-support";
import "@/lib/theme-applier";
import "@/index.css";
import "@/components/layout/shell/mobile-shell-touch-targets.css";

/**
 * THE LINE UNDER A BUBBLE NEVER COVERS WHAT FOLLOWS IT, in real Chrome.
 *
 * The real `ChatMessages` list under the bubble view's skin, in a bot's
 * conversation, over one conversation that holds every kind of item a bubble
 * can be followed by. A bubble whose time is hidden at rest opens its line
 * (time and actions) on hover; the specs check that the line reaches no
 * further than the room under the bubble and the 8px gap after it, and that
 * nothing moves. The rows, by their ids:
 *
 * - `answered`: a bubble, then an answered question in the same turn;
 * - `approved`: a bubble, then a decided approval in the same turn;
 * - `pair`: two bubbles of one turn, then `next-bot`;
 * - `next-bot`: a bubble whose row is followed by another bot row;
 * - `last-bot`: the run's last bubble, whose time shows at rest, then a person;
 * - `person-1`, `person-2`: a person's bubble, then their next one, then the
 *   bot's row;
 * - `person-3`: a person's bubble, then a day label.
 */

declare global {
  interface Window {
    __courierBubbleLineRoom?: {
      readonly ready: true;
      readonly setTheme: (mode: "light" | "dark") => void;
    };
  }
}

const EPIC_ID = "courier-bubble-line-room-epic";
const CHAT_ID = "courier-bubble-line-room-chat";
const HOST_ID = "courier-bubble-line-room-host";
const VIEW_TAB_ID = "courier-bubble-line-room-tab";
const INSTANCE_ID = "courier-bubble-line-room-instance";
const VIEWER_ID = "courier-bubble-line-room-viewer";
const BOT_NAME = "Release helper";
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Noon, so a few minutes either way stay on one local day. */
const START = Date.UTC(2026, 5, 10, 12, 0, 0);

function toolSegment(
  id: string,
  at: number,
  extra: Partial<ToolSegment>,
): ToolSegment {
  return {
    id,
    kind: "tool",
    toolName: "mcp__traycer_a2a__traycer_send_message",
    inputSummary: null,
    inputDetail: null,
    taskTodoItems: null,
    error: null,
    agentMessageSend: null,
    managedCommand: null,
    agentMessageReceipt: null,
    agentMessageDelivery: null,
    botSendReceipt: null,
    status: "completed",
    isStreaming: false,
    endState: null,
    stopped: false,
    progress: null,
    backgroundOutput: null,
    backgroundTask: false,
    imageResults: [],
    artifact: null,
    mcpApp: null,
    feedbackDraft: null,
    startedAt: at,
    durationMs: null,
    parentId: null,
    ...extra,
  };
}

function bubble(id: string, at: number, message: string): ToolSegment {
  return toolSegment(id, at, {
    agentMessageSend: {
      receiverAgentId: COURIER_PERSON_RECIPIENT,
      message,
      responseId: `${id}-response`,
      expectReply: false,
    },
  });
}

const QUESTION_ANSWERED: InterviewSegment = {
  id: "answered-question",
  kind: "interview",
  status: "completed",
  toolName: null,
  questions: [
    {
      questionId: "q1",
      question: "Should I restart the host now?",
      header: null,
      options: [
        { label: "Restart now", description: null, preview: null },
        { label: "Wait", description: null, preview: null },
      ],
      multiSelect: false,
      allowsCustomAnswer: null,
    },
  ],
  answers: [
    {
      questionId: "q1",
      question: "Should I restart the host now?",
      values: ["Restart now"],
      notes: null,
      selection: {
        questionIndex: 0,
        optionIndices: [0],
        optionLabels: ["Restart now"],
        customText: null,
      },
    },
  ],
  draftAnswers: [],
  outcome: "answered",
  settlement: null,
  error: null,
  delivery: null,
  forkedWithoutAnswer: false,
};

const APPROVAL_DECIDED: ApprovalSegment = {
  id: "decided-approval",
  kind: "approval",
  toolName: "bash",
  description: "bun run test",
  inputSummary: "bun run test",
  inputDetail: deriveToolInputDetail("bash", { command: "bun run test" }),
  decision: { approved: true, reason: null },
};

/** A message long enough to wrap, led by its own name so a spec can find it. */
function say(name: string): string {
  return `${name}: that is everything on the release so far, the notes match the changelog and the checks passed on the second run.`;
}

function personRow(index: number, at: number, text: string): ChatMessage {
  return { ...makeMessageAt(index, "user", at), content: text };
}

function botRow(
  index: number,
  at: number,
  segments: ChatMessage["segments"],
): ChatMessage {
  return {
    ...makeMessageAt(index, "assistant", at),
    completedAt: at + 10,
    persistentMessageId: `record-${String(index)}`,
    segments,
  };
}

/** Row ids are `message-<index>`; the spec names them by what they hold. */
function conversation(): ChatMessage[] {
  const at = (minutes: number): number => START + minutes * MINUTE_MS;
  return [
    personRow(0, at(0), "Person one: can you check the release notes?"),
    botRow(1, at(1), [
      bubble("answered-bubble", at(1), say("Answered")),
      QUESTION_ANSWERED,
    ]),
    personRow(2, at(2), "Person two: yes, restart it."),
    botRow(3, at(3), [
      bubble("approved-bubble", at(3), say("Approved")),
      APPROVAL_DECIDED,
    ]),
    personRow(4, at(4), "Person three: go ahead."),
    botRow(5, at(5), [
      bubble("pair-first", at(5), say("Pair first")),
      bubble("pair-second", at(5), say("Pair second")),
    ]),
    botRow(6, at(6), [bubble("next-bot-bubble", at(6), say("Next bot"))]),
    botRow(7, at(7), [bubble("last-bot-bubble", at(7), say("Last bot"))]),
    personRow(8, at(8), "Person four: thanks, that is all."),
    personRow(9, at(9), "Person five: one more thing, is the changelog final?"),
    botRow(10, at(10), [bubble("reply-bubble", at(10), say("Reply"))]),
    personRow(11, at(11), "Person six: great."),
    personRow(
      12,
      START + 2 * DAY_MS,
      "Person seven: back again two days later.",
    ),
    botRow(13, START + 2 * DAY_MS + MINUTE_MS, [
      bubble("later-bubble", START + 2 * DAY_MS + MINUTE_MS, say("Later")),
    ]),
  ];
}

function makeMeta(): SnapshotMetaEpic {
  return {
    schemaVersion: "1.0",
    epicLight: {
      id: EPIC_ID,
      title: "Task",
      initialUserPrompt: "",
      ticketCount: 0,
      specCount: 0,
      storyCount: 0,
      reviewCount: 0,
      status: "open",
      createdAt: 0,
      updatedAt: 0,
      createdBy: "u",
      version: "1",
    },
    permissionRole: "editor",
    repos: [],
    workspaces: [],
    repoMapping: [],
    workspaceFolders: [],
    unresolvedRepos: [],
    hostStateVectorBase64: encodeBase64(Y.encodeStateVector(new Y.Doc())),
  };
}

const SESSION = openFixtureSession({
  epicId: EPIC_ID,
  userId: null,
  meta: makeMeta(),
  seedDoc: Y.encodeStateAsUpdate(new Y.Doc()),
});
handleHostIds.set(SESSION, HOST_ID);
SESSION.store.setState({
  chats: {
    allIds: [CHAT_ID],
    byId: {
      [CHAT_ID]: chatProjection(CHAT_ID, {
        title: BOT_NAME,
        hostId: HOST_ID,
        userId: VIEWER_ID,
        chatKind: "bot",
        createdAt: 1,
        updatedAt: 1,
      }),
    },
  },
});

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});
const runnerHost = createFixtureRunnerHost();
const messengerFactory = createFixtureMessengerFactory({
  requestIdPrefix: "courier-bubble-line-room",
  extra: {},
});

function Conversation(): ReactNode {
  const [messages] = useState<ChatMessage[]>(conversation);
  const subagentDrillIn = useSubagentDrillIn(true);
  useLayoutEffect(() => {
    setInstanceLive(INSTANCE_ID, true);
  }, []);
  const noop = useCallback(() => undefined, []);
  return (
    <CourierSkinContext value>
      <div
        className="flex min-h-0 flex-1 flex-col"
        data-chat-keyboard-scroll-scope=""
        data-active="true"
      >
        <TileMinimapScope tileInstanceId={INSTANCE_ID}>
          <CourierConversationScope
            taskId={EPIC_ID}
            chatId={CHAT_ID}
            sessionHostId={HOST_ID}
            messageInput
            loaded
            messages={messages}
            transcriptWindow={null}
          >
            <ChatMessages
              taskTitle={BOT_NAME}
              taskId={CHAT_ID}
              epicId={EPIC_ID}
              hostId={null}
              payerHostId={null}
              messages={messages}
              transcriptWindow={null}
              onVisibleOrdinalRangeChange={noop}
              onFindReadOrdinalChange={noop}
              baselineEpoch={0}
              hydrationSequence={0}
              coldRewrittenMessageIds={new Set()}
              backgroundItems={undefined}
              getMessageActions={() => null}
              nextStepActions={null}
              instanceId={INSTANCE_ID}
              visible
              systemOverlayActive={false}
              scrollRequest={null}
              onScrollRequestSettled={null}
              onReaderMoved={null}
              layoutHandleRef={null}
              composerOverlayHeight={0}
              subagentDrillIn={subagentDrillIn}
            />
          </CourierConversationScope>
        </TileMinimapScope>
      </div>
    </CourierSkinContext>
  );
}

useAuthStore.setState({
  status: "signed-in",
  profile: {
    userId: VIEWER_ID,
    userName: "Vera Viewer",
    email: "viewer@example.com",
  },
});

window.__courierBubbleLineRoom = {
  ready: true,
  setTheme: (mode) => {
    useSettingsStore.getState().setTheme(mode);
  },
};

export function CourierBubbleLineRoomFixture(): ReactNode {
  return (
    <FixtureProviders
      queryClient={queryClient}
      runnerHost={runnerHost}
      messengerFactory={messengerFactory}
    >
      <EpicSessionContext value={SESSION}>
        <EpicViewTabContext value={VIEW_TAB_ID}>
          <TabHostContext value={HOST_ID}>
            <div className="flex h-safe-dvh w-full flex-col bg-canvas text-canvas-foreground">
              <Conversation />
            </div>
          </TabHostContext>
        </EpicViewTabContext>
      </EpicSessionContext>
    </FixtureProviders>
  );
}

mountFixturePage(() => <CourierBubbleLineRoomFixture />);
