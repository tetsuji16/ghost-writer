import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import type { GhostWriterConfig } from "../src/config.js";
import { OllamaProvider, OpenRouterProvider } from "../src/providers.js";

vi.mock("vscode", () => ({}));

const config = {
  ollamaUrl: "http://localhost:11434",
  openrouterUrl: "https://example.org/api/v1",
  openrouterApiKey: "dummy"
} as GhostWriterConfig;
const output = {} as vscode.OutputChannel;
const local = new OllamaProvider(config, output);
const remote = new OpenRouterProvider(config, output);

afterEach(() => vi.unstubAllGlobals());

describe("model discovery", () => {
  it("keeps valid empty catalogs distinct from errors", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ models: [] }))
      .mockResolvedValueOnce(Response.json({ data: [] })));
    expect(await local.listModels()).toEqual([]);
    expect(await remote.listModels()).toEqual([]);
  });

  it("reads names and IDs in server order", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ models: [{ name: "local" }] }))
      .mockResolvedValueOnce(Response.json({ data: [{ id: "b" }, { id: "a" }] })));
    expect(await local.listModels()).toEqual(["local"]);
    expect(await remote.listModels()).toEqual(["b", "a"]);
  });

  it.each([401, 403, 429, 503])("preserves HTTP %i without displaying response bodies", async status => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("private detail", { status })));
    for (const provider of [local, remote]) {
      await expect(provider.listModels()).rejects.toMatchObject({ status, message: `HTTP ${status}` });
    }
  });

  it("reports a missing key without fetching", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const provider = new OpenRouterProvider({ ...config, openrouterApiKey: "" }, output);
    await expect(provider.listModels()).rejects.toThrow("API key");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not expose raw network errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("private detail")));
    await expect(remote.listModels()).rejects.toThrow(/^Connection failed$/);
    await expect(local.listModels()).rejects.toThrow(/^Connection failed$/);
  });

  it("rejects broken catalogs instead of offering unusable entries", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ models: [{}] }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response("not JSON")));
    await expect(local.listModels()).rejects.toThrow("Invalid model list");
    await expect(remote.listModels()).rejects.toThrow("Invalid model list");
    await expect(remote.listModels()).rejects.toThrow("Invalid model list");
  });
});
