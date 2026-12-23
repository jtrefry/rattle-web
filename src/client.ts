/** The part of JSON Schema that the server's types use. */
interface Shape {
  type?: string;
  $ref?: string;
  enum?: string[];
  anyOf?: Shape[];
  items?: Shape;
  properties?: Record<string, Shape>;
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

/** What is wrong with `value`, or nothing. Fields it does not know are fine: the server may be newer. */
function problem(shape: Shape, value: unknown, at: string): string | undefined {
  if (shape.$ref !== undefined) {
    const named = types[shape.$ref];
    return named ? problem(named, value, at) : `${at}: unknown type ${shape.$ref}`;
  }
  if (shape.anyOf) {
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
      for (const [index, item] of value.entries()) {
        const found = problem(shape.items ?? {}, item, `${at}[${index}]`);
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
      return undefined;
    }
    default:
      return typeof value === shape.type ? undefined : `${at}: expected a ${shape.type}`;
  }
}

export interface Options {
  /** Values for the `{names}` in the route. */
  path?: Record<string, string>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

type Rest<R extends keyof Routes> = Routes[R]["body"] extends undefined
  ? [body?: undefined, options?: Options]
  : [body: Routes[R]["body"], options?: Options];

/**
 * Call a route, such as `api("PUT /me/username", {username: "ada"})`.
 * Resolves to its checked answer, or throws an `ApiError` with the server's
 * own message.
 */
export async function api<R extends keyof Routes>(route: R, ...[body, options = {}]: Rest<R>): Promise<Routes[R]["answer"]> {
  const [method = "GET", pattern = "/"] = route.split(" ");
  const path = pattern.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(options.path?.[name] ?? ""));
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
