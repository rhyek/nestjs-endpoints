/** An error of nestjs-endpoints, whose message starts as every one of them starts: the package's name. */
export function failure(message: string, options?: ErrorOptions): Error {
  return new Error(`nestjs-endpoints: ${message}`, options);
}
