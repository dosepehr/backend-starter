import { registerDecorator, ValidationOptions } from 'class-validator';

/** Passes when the value equals another property of the same object (e.g. password confirmation). */
export const IsEqualTo =
  (property: string, options?: ValidationOptions) =>
  (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isEqualTo',
      target: object.constructor,
      propertyName,
      constraints: [property],
      options: {
        message: `${propertyName} must match ${property}`,
        ...options,
      },
      validator: {
        validate: (value: unknown, args) =>
          value === (args?.object as Record<string, unknown>)[property],
      },
    });
  };
