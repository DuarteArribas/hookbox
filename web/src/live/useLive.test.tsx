import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, createTicket, listRequests } from "../api/client";
import { BinPage } from "../components/BinPage";
import { makeBin, makeSummary } from "../test/fixtures";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  listRequests: vi.fn(),
  createTicket: vi.fn(),
}));

const list = vi.mocked(listRequests);
const ticket = vi.mocked(createTicket);

/** Stands in for the browser's WebSocket: the test opens, sends and closes it. */
class FakeSocket {
  static all: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
  }
  open() {
    act(() => this.onopen?.());
  }
  receive(message: unknown) {
    act(() => this.onmessage?.({ data: JSON.stringify(message) }));
  }
  drop() {
    act(() => this.onclose?.());
  }
}

function latest(): FakeSocket {
  const socket = FakeSocket.all.at(-1);
  if (!socket) throw new Error("no socket opened");
  return socket;
}

beforeEach(() => {
  vi.resetAllMocks();
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  list.mockResolvedValue([]);
  ticket.mockImplementation(async () => ({
    url: `wss://ws.example/live?ticket=t${Math.random()}`,
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderPage(onDiscarded = () => {}) {
  return render(
    <BinPage
      bin={makeBin({ binId: "b1" })}
      viewToken="view"
      replacedExpired={false}
      onDiscarded={onDiscarded}
    />,
  );
}

async function connected() {
  await vi.waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  latest().open();
  expect(await screen.findByText("live")).toBeInTheDocument();
}

it("connects with a ticket, then re-lists the bin", async () => {
  renderPage();
  expect(screen.getByText("connecting…")).toBeInTheDocument();
  await connected();

  expect(ticket).toHaveBeenCalledWith("b1", "view");
  expect(latest().url).toMatch(/^wss:\/\/ws\.example\/live\?ticket=/);
  await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2)); // on mount, then after connecting
});

it("adds a pushed request as a new unread row, once (FR-9)", async () => {
  const pushed = makeSummary({ title: "pushed live" });
  renderPage();
  await connected();
  await screen.findByText("inbox · 0 requests", { exact: false });

  latest().receive({ type: "request.captured", request: pushed });
  latest().receive({ type: "request.captured", request: pushed }); // a duplicate
  latest().receive({ message: "Forbidden" }); // API Gateway's own error: ignored

  const rows = within(screen.getByRole("list")).getAllByRole("button");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent("pushed live");
  expect(screen.getByText("· 1 unread")).toBeInTheDocument();
});

it("keeps a request pushed while the re-list is on its way (ADR-0016)", async () => {
  let finishList: (items: never[]) => void = () => {};
  renderPage();
  await screen.findByText("inbox · 0 requests", { exact: false });
  list.mockImplementation(() => new Promise((resolve) => (finishList = resolve)));
  await connected(); // starts the re-list, which hasn't answered yet

  const pushed = makeSummary({ title: "arrived meanwhile" });
  latest().receive({ type: "request.captured", request: pushed });
  await act(async () => finishList([])); // a list read before the request was stored

  expect(screen.getByText("arrived meanwhile")).toBeInTheDocument();
});

it("reconnects after a close, with a new ticket, and re-lists again", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderPage();
  await connected();
  const first = latest();

  first.drop(); // e.g. the 10-minute idle limit
  expect(screen.getByText("reconnecting…")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(1000)); // the first wait is at most 1 s

  await vi.waitFor(() => expect(FakeSocket.all).toHaveLength(2));
  expect(latest().url).not.toBe(first.url); // tickets work once: a new one each time
  latest().open();
  expect(await screen.findByText("live")).toBeInTheDocument();
  await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(3));
});

it("treats a 404 for the ticket as an expired bin", async () => {
  ticket.mockRejectedValue(new ApiError(404, null, null));
  const onDiscarded = vi.fn();
  renderPage(onDiscarded);

  await vi.waitFor(() => expect(onDiscarded).toHaveBeenCalledOnce());
  expect(FakeSocket.all).toHaveLength(0);
});

it("closes the connection when the page goes away, and doesn't reconnect", async () => {
  const { unmount } = renderPage();
  await connected();
  const socket = latest();

  unmount();
  socket.drop();

  expect(socket.closed).toBe(true);
  expect(FakeSocket.all).toHaveLength(1);
});
