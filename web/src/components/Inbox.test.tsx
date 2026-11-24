import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { listRequests, createTicket } from "../api/client";
import { loadRead } from "../inbox/readMarks";
import { makeBin, makeSummary } from "../test/fixtures";
import { BinPage } from "./BinPage";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  createTicket: vi.fn(),
  listRequests: vi.fn(),
  getRequest: vi.fn(() => new Promise(() => {})), // the inspector stays "loading"
}));

const list = vi.mocked(listRequests);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createTicket).mockReturnValue(new Promise(() => {})); // stays offline
});

function renderPage() {
  render(
    <BinPage
      bin={makeBin({ binId: "b1" })}
      viewToken="t"
      replacedExpired={false}
      onDiscarded={() => {}}
    />,
  );
}

function rows() {
  return within(screen.getByRole("list")).getAllByRole("button");
}

it("marks requests unread until they are opened, and remembers it (FR-9)", async () => {
  const first = makeSummary({ title: "first" });
  const second = makeSummary({ title: "second" });
  list.mockResolvedValue([second, first]);
  const user = userEvent.setup();
  renderPage();

  expect(await screen.findByText("· 2 unread")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /second/ }));

  expect(screen.getByText("· 1 unread")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /second/ })).toHaveAttribute("aria-current", "true");
  expect(loadRead("b1")).toEqual(new Set([second.requestId]));
});

it("shows 50 requests at a time, with more on demand (FR-12)", async () => {
  list.mockResolvedValue(Array.from({ length: 70 }, () => makeSummary()));
  const user = userEvent.setup();
  renderPage();

  await screen.findByText("showing 50 of 70");
  expect(rows()).toHaveLength(50);

  await user.click(screen.getByRole("button", { name: "show more" }));
  expect(rows()).toHaveLength(70);
});

it("filters by method (FR-11)", async () => {
  list.mockResolvedValue([makeSummary({ method: "GET" }), makeSummary({ method: "POST" })]);
  const user = userEvent.setup();
  renderPage();

  await screen.findByText(/2 requests/);
  await user.selectOptions(screen.getByLabelText("method"), "GET");

  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toHaveTextContent("GET");
});

it("shows captured text as text, never as HTML (NFR-17)", async () => {
  const attack = '<img src=x onerror="alert(1)">';
  list.mockResolvedValue([makeSummary({ title: attack })]);
  renderPage();

  expect(await screen.findByText(attack)).toBeInTheDocument();
  expect(document.querySelector("img")).toBeNull();
});

it("says when the bin is empty", async () => {
  list.mockResolvedValue([]);
  renderPage();

  expect(await screen.findByText(/no requests yet/)).toBeInTheDocument();
});

it("moves through the requests with the arrow keys, and Esc closes the request (NFR-15)", async () => {
  const older = makeSummary({ title: "older" });
  const newer = makeSummary({ title: "newer" });
  list.mockResolvedValue([newer, older]);
  const user = userEvent.setup();
  renderPage();

  await user.click(await screen.findByRole("button", { name: /newer/ }));
  await user.keyboard("{ArrowDown}");

  const olderRow = screen.getByRole("button", { name: /older/ });
  expect(olderRow).toHaveAttribute("aria-current", "true");
  expect(olderRow).toHaveFocus();

  await user.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "Inspector" })).toBeNull();
  expect(olderRow).toHaveFocus();
});
