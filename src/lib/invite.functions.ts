import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Invite codes are checked on the server so the accepted list never ships to the browser. */
export const verifyInviteCode = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ code: z.string().trim().min(1).max(64) }).parse(data))
  .handler(async ({ data }) => {
    const { isValidInviteCode } = await import("./invite-codes");
    const configured = process.env["INVITE_CODES"] ?? process.env["VITE_INVITE_CODES"] ?? "";
    return { valid: isValidInviteCode(data.code, configured) };
  });
