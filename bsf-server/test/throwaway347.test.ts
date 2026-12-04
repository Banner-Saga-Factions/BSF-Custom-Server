import { it, expect } from "vitest";

// Throwaway for #347: a new let never reassigned, and a layout Prettier rejects. Not to be merged.
it("throwaway for #347", () => {
    let n = 1;
    expect( n ).toBe(1);
});
