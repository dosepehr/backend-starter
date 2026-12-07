import { WinstonModuleOptions } from 'nest-winston';
import { format, transports } from 'winston';

const { combine, timestamp, printf, colorize, errors } = format;

// Nest's ExceptionsHandler logs duplicate what AllExceptionsFilter already logs.
const dropNestExceptionLogs = format((info) =>
  info.context === 'ExceptionsHandler' ? false : info,
);

const line = printf((info) => {
  const { level, message, timestamp, context, stack } = info as {
    level: string;
    message: string;
    timestamp: string;
    context?: string;
    stack?: string;
  };
  const ctx = context ? `[${context}] ` : '';
  const trace = stack ? `\n${stack}` : '';
  return `${timestamp} [${level}] ${ctx}${message}${trace}`;
});

const buildFormat = (withColor: boolean) =>
  combine(
    dropNestExceptionLogs(),
    errors({ stack: true }),
    ...(withColor ? [colorize({ all: true })] : []),
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    line,
  );

export const loggerConfig: WinstonModuleOptions = {
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  // Keep test runs out of the console and the log files.
  silent: process.env.NODE_ENV === 'test',
  transports: [
    new transports.Console({ format: buildFormat(true) }),
    new transports.File({
      filename: 'logs/error.log',
      level: 'error',
      format: buildFormat(false),
    }),
    new transports.File({
      filename: 'logs/combined.log',
      format: buildFormat(false),
    }),
  ],
};
