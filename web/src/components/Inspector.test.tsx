import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import {
  ApiError,
  deleteAllRequests,
  deleteRequest,
  getRequest,
  listRequests,
  renameRequest,
  type CapturedRequest,
  createTicket,
} from "../api/client";
import { makeBin, makeSummary } from "../test/fixtures";
import { BinPage } from "./BinPage";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  createTicket: vi.fn(),
  listRequests: vi.fn(),
  getRequest: vi.fn(),
  renameRequest: vi.fn(),
  deleteRequest: vi.fn(),
  deleteAllRequests: vi.fn(),
}));

const get = vi.mocked(getRequest);

function captured(overrides: Partial<CapturedRequest> = {}): CapturedRequest {
  return {
    ...makeSummary(),
    query: "",
    headers: [["content-type", "application/json"]],
    body: btoa('{"ok":true}'),
    ...overrides,
  };
}

async function open(request: CapturedRequest, others: CapturedRequest[] = []) {
  vi.mocked(listRequests).mockResolvedValue([request, ...others]);
  get.mockImplementation(async (_bin, _token, id) => {
    const found = [request, ...others].find((r) => r.requestId === id);
    if (!found) throw new ApiError(404, null, null);
    return found;
  });
  const user = userEvent.setup();
  render(<BinPage bin={makeBin()} viewToken="t" replacedExpired={false} onDiscarded={() => {}} />);
  await user.click(await screen.findByRole("button", { name: new RegExp(request.title) }));
  return { user, inspector: await screen.findByRole("region", { name: "Inspector" }) };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createTicket).mockReturnValue(new Promise(() => {})); // stays offline
});

it("shows the title, summary line and formatted body (FR-15 to FR-18)", async () => {
  const { inspector } = await open(
    captured({ title: "GitHub · push", sender: "github", sourceIp: "203.0.113.7" }),
  );

  const view = within(inspector);
  expect(await view.findByRole("heading", { name: "GitHub · push" })).toBeInTheDocument();
  expect(view.getByText("203.0.113.7")).toBeInTheDocument();
  expect(view.getByText(/"ok": true/)).toBeInTheDocument();
});

it("shows a captured body as text, never as HTML (NFR-17)", async () => {
  const attack = "<script>alert(1)</script><img src=x onerror=alert(2)>";
  const { inspector } = await open(
    captured({ contentType: "text/html", body: btoa(attack), headers: [["x-a", attack]] }),
  );

  expect(await within(inspector).findAllByText(attack)).not.toHaveLength(0);
  expect(document.querySelector("script, img")).toBeNull();
});

it("switches the received time between UTC and local time (FR-17)", async () => {
  const { user, inspector } = await open(captured({ receivedAt: "2026-11-24T10:00:00+00:00" }));
  const view = within(inspector);

  expect(await view.findByText("2026-11-24T10:00:00Z")).toBeInTheDocument();
  await user.click(view.getByRole("button", { name: "show local time" }));
  expect(view.getByRole("button", { name: "show UTC" })).toBeInTheDocument();
});

it("links a retry to the original delivery (FR-34)", async () => {
  const original = captured({ title: "original" });
  const retry = captured({ title: "the retry", retryOf: original.requestId });
  const { user, inspector } = await open(retry, [original]);

  await user.click(
    await within(inspector).findByRole("button", { name: `retry of ${original.requestId}` }),
  );

  const reopened = await screen.findByRole("region", { name: "Inspector" });
  expect(await within(reopened).findByRole("heading", { name: "original" })).toBeInTheDocument();
});

it("copies the request as curl (FR-20, FR-21)", async () => {
  const { user, inspector } = await open(captured({ method: "PUT", path: "/x" }));

  await user.click(await within(inspector).findByRole("button", { name: "copy as curl" }));

  expect(await navigator.clipboard.readText()).toMatch(
    /^curl -X 'PUT' 'http:\/\/localhost:3000\/x'/,
  );
});

it("renames a request, and the inbox shows the new title at once (FR-15)", async () => {
  const request = captured({ title: "POST /x" });
  vi.mocked(renameRequest).mockImplementation(async (_b, _t, _id, title) => ({
    ...request,
    title,
  }));
  const { user, inspector } = await open(request);
  const view = within(inspector);

  await user.click(await view.findByRole("button", { name: "rename" }));
  const input = view.getByRole("textbox", { name: "title" });
  await user.clear(input);
  await user.type(input, "  stripe test  {Enter}");

  expect(renameRequest).toHaveBeenCalledWith("b1", "t", request.requestId, "stripe test");
  expect(await view.findByRole("heading", { name: "stripe test" })).toBeInTheDocument();
  const inbox = screen.getByRole("region", { name: "Inbox" });
  expect(within(inbox).getByText("stripe test")).toBeInTheDocument();
});

it("refuses an empty title", async () => {
  const { user, inspector } = await open(captured());
  const view = within(inspector);

  await user.click(await view.findByRole("button", { name: "rename" }));
  await user.clear(view.getByRole("textbox", { name: "title" }));

  expect(view.getByRole("button", { name: "save" })).toBeDisabled();
});

it("deletes one request and closes the inspector (FR-13)", async () => {
  const request = captured({ title: "doomed" });
  vi.mocked(deleteRequest).mockResolvedValue(undefined);
  const { user, inspector } = await open(request);

  await user.click(within(inspector).getByRole("button", { name: "delete" }));

  expect(screen.queryByRole("region", { name: "Inspector" })).toBeNull();
  expect(screen.queryByText("doomed")).toBeNull();
});

it("asks before deleting all requests, and keeps them on cancel (FR-13)", async () => {
  vi.mocked(deleteAllRequests).mockResolvedValue(undefined);
  const { user } = await open(captured({ title: "keep me" }));
  const inbox = within(screen.getByRole("region", { name: "Inbox" }));

  await user.click(inbox.getByRole("button", { name: "delete all" }));
  await user.click(inbox.getByRole("button", { name: "cancel" }));
  expect(deleteAllRequests).not.toHaveBeenCalled();

  await user.click(inbox.getByRole("button", { name: "delete all" }));
  const confirm = inbox.getByRole("group", { name: /Delete all 1 requests/ });
  await user.click(within(confirm).getByRole("button", { name: "delete all" }));

  expect(deleteAllRequests).toHaveBeenCalledWith("b1", "t");
  expect(await inbox.findByText(/no requests yet/)).toBeInTheDocument();
});
