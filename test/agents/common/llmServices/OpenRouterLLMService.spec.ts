import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CriticalError } from "@core/Errors/CriticalError.js";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
}));

vi.mock("@langchain/openrouter", () => ({
  ChatOpenRouter: class {
    invoke = invokeMock;

    bindTools() {
      return this;
    }
  },
}));

import { OpenRouterLLMService } from "@agents/common/llmServices/OpenRouterLLMService.js";

describe("OpenRouterLLMService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invokeMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("retries an OpenRouter rate limit once after 30 seconds", async () => {
    const response = new AIMessage("recovered");
    const rateLimitError = Object.assign(new Error("Rate limit exceeded"), {
      name: "OpenRouterRateLimitError",
    });
    invokeMock
      .mockRejectedValueOnce(rateLimitError)
      .mockResolvedValueOnce(response);

    const result = new OpenRouterLLMService().invoke([
      new HumanMessage("hello"),
    ]);

    await vi.advanceTimersByTimeAsync(29_999);
    expect(invokeMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe(response);
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry unrelated errors", async () => {
    const error = new Error("Unexpected failure");
    invokeMock.mockRejectedValue(error);

    const result = new OpenRouterLLMService().invoke([
      new HumanMessage("hello"),
    ]);

    const rejection = result.catch((caughtError) => caughtError);
    await expect(rejection).resolves.toBeInstanceOf(CriticalError);
    await expect(rejection).resolves.toMatchObject({ error });
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry again if the retry also hits the rate limit", async () => {
    const rateLimitError = Object.assign(new Error("Rate limit exceeded"), {
      metadata: { limit_source: "openrouter_free_tier_per_minute" },
    });
    invokeMock.mockRejectedValue(rateLimitError);

    const result = new OpenRouterLLMService().invoke([
      new HumanMessage("hello"),
    ]);
    const rejection = result.catch((caughtError) => caughtError);

    await vi.advanceTimersByTimeAsync(30_000);
    await expect(rejection).resolves.toBeInstanceOf(CriticalError);
    await expect(rejection).resolves.toMatchObject({ error: rateLimitError });
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });
});
