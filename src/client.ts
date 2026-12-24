/** The part of JSON Schema that the server's types use. */
interface Shape {
  type?: string;
  $ref?: string;
  enum?: string[];
  anyOf?: Shape[];
  items?: Shape;
  prefixItems?: Shape[];
  properties?: Record<string, Shape>;
  additionalProperties?: Shape;
  required?: string[];
}

/** A refusal from the server, or an answer that could not be used. */
export class ApiError extends Error {
  /** The HTTP status, or 0 when the server did not answer. */
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The `type` that every message of this shape has. */
function tag(shape: Shape): string | undefined {
  const named = shape.$ref === undefined ? shape : types[shape.$ref];
  return named?.properties?.["type"]?.enum?.[0];
}

/** What is wrong with `value`, or nothing. Fields it does not know are fine: the server may be newer. */
function problem(shape: Shape, value: unknown, at: string): string | undefined {
  if (shape.$ref !== undefined) {
    const named = types[shape.$ref];
    return named ? problem(named, value, at) : `${at}: unknown type ${shape.$ref}`;
  }
  if (shape.anyOf) {
    // Of messages told apart by `type`, only one is worth checking.
    const type = isObject(value) ? value["type"] : undefined;
    const meant = typeof type === "string" ? shape.anyOf.find((one) => tag(one) === type) : undefined;
    if (meant) return problem(meant, value, at);
    return shape.anyOf.some((one) => problem(one, value, at) === undefined) ? undefined : `${at}: fits no choice`;
  }
  if (shape.enum) {
    return typeof value === "string" && shape.enum.includes(value) ? undefined : `${at}: unknown name`;
  }
  switch (shape.type) {
    case undefined:
      return undefined;
    case "null":
      return value === null ? undefined : `${at}: expected null`;
    case "integer":
      return Number.isInteger(value) ? undefined : `${at}: expected an integer`;
    case "array": {
      if (!Array.isArray(value)) return `${at}: expected an array`;
      if (shape.prefixItems && shape.prefixItems.length !== value.length) return `${at}: wrong length`;
      for (const [index, item] of value.entries()) {
        const found = problem(shape.prefixItems?.[index] ?? shape.items ?? {}, item, `${at}[${index}]`);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    case "object": {
      if (!isObject(value)) return `${at}: expected an object`;
      for (const [name, inner] of Object.entries(shape.properties ?? {})) {
        if (value[name] === undefined) {
          if (shape.required?.includes(name)) return `${at}.${name}: missing`;
          continue;
        }
        const found = problem(inner, value[name], `${at}.${name}`);
        if (found !== undefined) return found;
      }
      if (shape.additionalProperties) {
        for (const [name, item] of Object.entries(value)) {
          const found = problem(shape.additionalProperties, item, `${at}.${name}`);
          if (found !== undefined) return found;
        }
      }
      return undefined;
    }
    default:
      return typeof value === shape.type ? undefined : `${at}: expected a ${shape.type}`;
  }
}

/** The values that go in a route's URL, and how to send the request. */
export type Options<R extends keyof Routes> =
  & (Routes[R] extends { path: infer P } ? { path: P } : unknown)
  & (Routes[R] extends { query: infer Q } ? (Record<never, never> extends Q ? { query?: Q } : { query: Q }) : unknown)
  & { headers?: Record<string, string>; signal?: AbortSignal };

type Rest<R extends keyof Routes> = Record<never, never> extends Options<R>
  ? (Routes[R]["body"] extends undefined
    ? [body?: undefined, options?: Options<R>]
    : [body: Routes[R]["body"], options?: Options<R>])
  : [body: Routes[R]["body"], options: Options<R>];

/** The URL of a route, with its values in place. */
function address(pattern: string, path: Record<string, unknown> = {}, query: Record<string, unknown> = {}): string {
  const values = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    for (const one of Array.isArray(value) ? value : [value]) if (one !== undefined) values.append(name, String(one));
  }
  const filled = pattern.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(String(path[name])));
  return values.size > 0 ? `${filled}?${values}` : filled;
}

/**
 * Call a route, such as `api("PUT /me/username", {username: "ada"})`.
 * Resolves to its checked answer, or throws an `ApiError` with the server's
 * own message.
 */
export async function api<R extends keyof Routes>(route: R, ...[body, given]: Rest<R>): Promise<Routes[R]["answer"]> {
  const [method = "GET", pattern = "/"] = route.split(" ");
  const options: { path?: Record<string, unknown>; query?: Record<string, unknown>; headers?: Record<string, string>; signal?: AbortSignal } = given ?? {};
  const path = address(pattern, options.path, options.query);
  const init: RequestInit = { method, headers: { ...options.headers } };
  if (body !== undefined) {
    init.headers = { ...options.headers, "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  if (options.signal) init.signal = options.signal;
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new ApiError(0, "The server did not answer. Try again.");
  }
  const answer: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = isObject(answer) && typeof answer["error"] === "string" ? answer["error"] : "Something went wrong. Try again.";
    throw new ApiError(response.status, message);
  }
  const shape = answers[route];
  const wrong = shape && problem(shape, answer, route);
  if (wrong !== undefined) {
    console.error(`unexpected answer: ${wrong}`);
    throw new ApiError(response.status, "The server's answer could not be read. Reload the page.");
  }
  return answer as Routes[R]["answer"];
}

/** An open WebSocket, from `connect`. */
export interface Connection<P extends keyof Sockets> {
  readonly socket: WebSocket;
  /** Send a message. Before the socket opens and after it closes, does nothing. */
  send(message: Sockets[P]["takes"]): void;
}

/**
 * Open the WebSocket at `path`, on the page's own host. `hear` gets each
 * message, checked. One of the wrong shape is reported in the console and
 * goes no further.
 */
export function connect<P extends keyof Sockets>(path: P, hear: (message: Sockets[P]["sends"]) => void): Connection<P> {
  const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`);
  socket.addEventListener("message", (event) => {
    let message: unknown;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      message = undefined;
    }
    const wrong = problem(sends[path], message, path);
    if (wrong === undefined) hear(message as Sockets[P]["sends"]);
    else console.error(`unexpected message: ${wrong}`);
  });
  return {
    socket,
    send(message) {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
  };
}
