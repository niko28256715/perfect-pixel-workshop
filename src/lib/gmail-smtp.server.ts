/** Fixed-host implicit TLS, AUTH only: no test email is sent or counted. */
export async function testGmailSmtp(email: string, password: string): Promise<boolean> {
  const { connect } = await import("node:tls");
  const { Buffer } = await import("node:buffer");
  return new Promise<boolean>((resolve) => {
    const socket = connect({ host: "smtp.gmail.com", port: 465, servername: "smtp.gmail.com", rejectUnauthorized: true });
    let stage = 0;
    let buffer = "";
    let finished = false;
    const finish = (passed: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(passed);
    };
    const timer = setTimeout(() => finish(false), 12000);
    socket.on("error", () => finish(false));
    socket.on("close", () => finish(false));
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      if (buffer.length > 16384) return finish(false);
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n");
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (!/^\d{3} /.test(line)) continue;
        const code = Number(line.slice(0, 3));
        if (stage === 0 && code === 220) { stage = 1; socket.write("EHLO niko.local\r\n"); }
        else if (stage === 1 && code === 250) { stage = 2; socket.write("AUTH LOGIN\r\n"); }
        else if (stage === 2 && code === 334) { stage = 3; socket.write(`${Buffer.from(email).toString("base64")}\r\n`); }
        else if (stage === 3 && code === 334) { stage = 4; socket.write(`${Buffer.from(password).toString("base64")}\r\n`); }
        else if (stage === 4 && code === 235) { finish(true); }
        else { finish(false); }
      }
    });
  });
}

export async function encryptGmailPassword(password: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(password));
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...new Uint8Array(ciphertext)))}`;
}

export async function decryptGmailPassword(ciphertext: string, secret: string) {
  const [encodedIv, encodedData] = ciphertext.split(".");
  if (!encodedIv || !encodedData) throw new Error("Saved Gmail credentials are unavailable.");
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)), "AES-GCM", false, ["decrypt"]);
  const bytes = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(encodedIv) }, key, bytes(encodedData));
  return new TextDecoder().decode(plaintext);
}