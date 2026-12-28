import type { FactoryProvider, Type } from '@nestjs/common';

type Token<T> = Type<T> | (abstract new (...args: never[]) => T);

/**
 * Registers a class with its dependencies written out. TypeScript checks their types and order, and
 * nothing depends on decorator metadata, which the test runner does not produce.
 */
export const provide = <T, D extends unknown[]>(
  type: new (...dependencies: D) => T,
  ...inject: { [K in keyof D]: Token<D[K]> }
): FactoryProvider<T> => ({
  provide: type,
  inject: inject as Type<unknown>[],
  useFactory: (...dependencies: unknown[]) => new type(...(dependencies as D)),
});

/** Uses `value` wherever the abstract class `token` is asked for. */
export const provideValue = <T>(token: Token<T>, value: T): FactoryProvider<T> => ({
  provide: token,
  useFactory: () => value,
});
