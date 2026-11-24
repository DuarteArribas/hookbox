import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { ApiError, createBin, deleteBin, getBin, listRequests, createTicket } from "./api/client";
import { loadBin, saveBin } from "./bin/storage";
import { makeCreatedBin } from "./test/fixtures";

vi.mock("./api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api/client")>()),
  createTicket: vi.fn(),
  createBin: vi.fn(),
  getBin: vi.fn(),
  listRequests: vi.fn(),
  deleteBin: vi.fn(),
}));

const create = vi.mocked(createBin);
const url = "https://api.example.test/h/capture-token";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createTicket).mockReturnValue(new Promise(() => {})); // stays offline
  vi.mocked(listRequests).mockResolvedValue([]);
});

it("shows the capture URL with a copy button and the visibility notice", async () => {
  create.mockResolvedValue(makeCreatedBin({ captureUrl: url }));
  const user = userEvent.setup();
  render(<App />);

  expect(await screen.findByText(url)).toBeInTheDocument();
  expect(screen.getByText(/production secrets/)).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "copy" }));
  expect(await navigator.clipboard.readText()).toBe(url);
  expect(screen.getByRole("button", { name: "copied" })).toBeInTheDocument();
});

it("tells a returning visitor that their bin expired", async () => {
  saveBin({ binId: "old", viewToken: "t" });
  vi.mocked(getBin).mockRejectedValue(new ApiError(404, null, null));
  create.mockResolvedValue(makeCreatedBin());
  render(<App />);

  expect(await screen.findByRole("status")).toHaveTextContent("previous bin expired");
});

it("explains a rate limit and opens the bin on retry", async () => {
  create.mockRejectedValueOnce(new ApiError(429, null, 600));
  create.mockResolvedValueOnce(makeCreatedBin({ captureUrl: url }));
  const user = userEvent.setup();
  render(<App />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Try again in 10 min");
  await user.click(screen.getByRole("button", { name: "retry" }));

  expect(await screen.findByText(url)).toBeInTheDocument();
});

it("replaces the bin with a new URL after confirmation (FR-3)", async () => {
  create
    .mockResolvedValueOnce(makeCreatedBin({ binId: "old", captureUrl: url }))
    .mockResolvedValueOnce(
      makeCreatedBin({ binId: "new", captureUrl: `${url}-2`, viewToken: "v2" }),
    );
  vi.mocked(deleteBin).mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<App />);

  await user.click(await screen.findByRole("button", { name: "new URL" }));
  await user.click(screen.getByRole("button", { name: "delete and get a new URL" }));

  expect(await screen.findByText(`${url}-2`)).toBeInTheDocument();
  expect(deleteBin).toHaveBeenCalledWith("old", "view-token");
  expect(loadBin()).toEqual({ binId: "new", viewToken: "v2" });
});
