import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";

import { server } from "../../test/msw/server";
import { WrappedSection, WRAPPED_COLLAPSED_KEY } from "./WrappedSection";
import { useWrapped, type Wrapped } from "./wrappedApi";

const WRAPPED: Wrapped = {
  year: 2026,
  content: {
    title: "Your GeneGenie Wrapped 2026",
    intro: "A **big** year.",
    stats: [{ value: "311", label: "questions asked" }],
    cards: [
      { title: "Fridge note", body: "ADAM17 lowers shedding.", printable: true },
      { title: "Plain card", body: "No print here.", printable: false },
    ],
    match: { name: "Someone Else", body: "You both asked about PCSK9." },
  },
};

beforeEach(() => localStorage.clear());

describe("WrappedSection", () => {
  it("starts collapsed for a user who never opened it", () => {
    render(<WrappedSection wrapped={WRAPPED} />);
    expect(screen.getByRole("button", { name: "Show wrapped" })).toBeInTheDocument();
  });

  it("shows stats, cards, the match and a print button only where asked", () => {
    localStorage.setItem(`${WRAPPED_COLLAPSED_KEY}-2026`, "0");
    render(<WrappedSection wrapped={WRAPPED} />);
    expect(screen.getByText("311")).toBeInTheDocument();
    expect(screen.getByText("big")).toBeInTheDocument();
    expect(screen.getByText("Someone Else")).toBeInTheDocument();
    expect(screen.getByText("Match of the year")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /print/i })).toHaveLength(1);
  });

  it("remembers being opened and closed per year", () => {
    render(<WrappedSection wrapped={WRAPPED} />);
    fireEvent.click(screen.getByText(WRAPPED.content.title));
    expect(localStorage.getItem(`${WRAPPED_COLLAPSED_KEY}-2026`)).toBe("0");
    fireEvent.click(screen.getByText(WRAPPED.content.title));
    expect(localStorage.getItem(`${WRAPPED_COLLAPSED_KEY}-2026`)).toBe("1");
  });
});

describe("useWrapped", () => {
  it("is null for a user with nothing stored", async () => {
    const { result } = renderHook(() => useWrapped());
    await waitFor(() => expect(result.current).toBeNull());
  });

  it("returns the stored year-in-review", async () => {
    server.use(http.get("*/v1/chat/wrapped", () => HttpResponse.json(WRAPPED)));
    const { result } = renderHook(() => useWrapped());
    await waitFor(() => expect(result.current?.year).toBe(2026));
  });
});
