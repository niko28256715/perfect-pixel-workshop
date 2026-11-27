import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SupportWidget } from "@/components/agency/SupportWidget";
import { submitAgencySupportTicket } from "@/lib/platform.functions";

vi.mock("@/lib/platform.functions", () => ({
  submitAgencySupportTicket: vi.fn().mockResolvedValue({ id: "ticket-123" }),
}));

vi.mock("@/lib/niko-brain-client", () => ({
  invokeNikoBrain: vi.fn().mockResolvedValue({ reply: "Your support request is logged." }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("agency support ticket desk", () => {
  it("submits issue reports to the support request queue", async () => {
    render(<SupportWidget agencyName="Example Agency" />);

    fireEvent.click(screen.getByRole("button", { name: "Report Issue / Request Custom Feature" }));
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "problem" } });
    fireEvent.change(screen.getByPlaceholderText(/Subject/), {
      target: { value: "CSV import problem" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Describe the issue or feature/), {
      target: { value: "CSV rows are not importing." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit Support Request" }));

    await waitFor(() => {
      expect(submitAgencySupportTicket).toHaveBeenCalledWith({
        data: {
          category: "problem",
          subject: "CSV import problem",
          content: "CSV rows are not importing.",
        },
      });
    });
    expect(await screen.findByText(/Ticket Logged/)).toBeInTheDocument();
  });
});
