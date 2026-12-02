import { describe, expect, it } from "vitest"
import { RateLimiter } from "../src"

describe("RateLimiter", () => {
  it("allows `limit` requests per key per window, sliding", () => {
    let now = 0
    const limiter = new RateLimiter(2, 1000, () => now)
    expect(limiter.take("a")).toBe(true)
    now = 400
    expect(limiter.take("a")).toBe(true)
    expect(limiter.take("a")).toBe(false)
    expect(limiter.take("b")).toBe(true)
    now = 1001 // the first request has left the window
    expect(limiter.take("a")).toBe(true)
    expect(limiter.take("a")).toBe(false)
    now = 1401
    expect(limiter.take("a")).toBe(true)
  })
})
