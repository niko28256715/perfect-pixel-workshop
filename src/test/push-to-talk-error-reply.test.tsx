import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PushToTalk } from "@/components/agency/PushToTalk";

describe("PushToTalk request failures", () => {
  it("adds a visible assistant status reply when an action fails", async () => {
    window.localStorage.clear();
    render(
      <PushToTalk
        agentName="Growth Director"
        agencyName="Niko"
        inputPlaceholder="Command Growth Director"
        onRespond={async () => {
          throw new Error("First saved Gmail account is paused; unpause it before sending.");
        }}
      />,
    );

    const input = screen.getByPlaceholderText("Command Growth Director");
    fireEvent.change(input, {
      target: { value: "Send email to lead@example.com" },
    });
    const form = input.closest("form");
    if (!form) throw new Error("Expected the Growth Director input to be in a form.");
    fireEvent.submit(form);
    await waitFor(() => {
      expect(
        screen.getByText(/Growth Director status: First saved Gmail account is paused/),
      ).toBeInTheDocument();
    });
  });
});
