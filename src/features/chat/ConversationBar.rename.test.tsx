import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import { ConversationBar } from "./ConversationBar";

type Submit = (title: string) => Promise<void>;

describe("ConversationBar rename", () => {
  it("offers no rename where the title is not the user's to change", () => {
    render(<ConversationBar title="Secret Chat" secret actions={[]} />);
    expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();
  });

  it("edits the stored title in place, not the placeholder shown for an unnamed chat", async () => {
    const onSubmit = vi.fn<Submit>().mockResolvedValue(undefined);
    render(
      <ConversationBar
        title="New conversation"
        secret={false}
        actions={[]}
        rename={{ initial: "", onSubmit }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: "Rename conversation: New conversation" });
    expect(field).toHaveValue("");
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();

    fireEvent.change(field, { target: { value: "APOE and lipids" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(screen.getByRole("heading")).toBeInTheDocument());
    expect(onSubmit).toHaveBeenCalledWith("APOE and lipids");
  });

  it("keeps the field open with the reason when the rename fails", async () => {
    render(
      <ConversationBar
        title="APOE"
        secret={false}
        actions={[]}
        rename={{ initial: "APOE", onSubmit: vi.fn<Submit>().mockRejectedValue(new Error("HTTP 500")) }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "APOE and lipids" } });
    fireEvent.keyDown(field, { key: "Enter" });

    expect(await screen.findByText("HTTP 500")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("APOE and lipids");
  });
});
