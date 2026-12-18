import type { TemplateChannel, TemplateParameter } from '../types/notificationBuilder';

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function validateTemplate(input: {
  name: string;
  channel: TemplateChannel;
  subject: string;
  htmlBody: string;
  textBody: string;
  parameters: TemplateParameter[];
}): string[] {
  const errors: string[] = [];
  const body = input.channel === 'EMAIL' ? input.htmlBody : input.textBody;
  const fields = [
    ...(input.channel === 'EMAIL' ? [input.subject, input.htmlBody] : []),
    input.textBody,
  ];

  if (!input.name.trim()) errors.push('Template name is required.');
  if (!body.trim()) errors.push('Template body is required.');
  if (input.channel === 'EMAIL' && !input.subject.trim())
    errors.push('Email subject is required.');
  if (input.channel === 'EMAIL' && !input.htmlBody.trim())
    errors.push('Email HTML body is required.');

  const used = new Set<string>();
  for (const field of fields) {
    const matches = [...field.matchAll(/\{\{([^{}]*)\}\}/g)];
    for (const match of matches) {
      const key = match[1].trim();
      if (!KEY.test(key)) errors.push(`Invalid placeholder: {{${key}}}`);
      else used.add(key);
    }
    const remainder = field.replace(/\{\{[^{}]*\}\}/g, '');
    if (remainder.includes('{{') || remainder.includes('}}'))
      errors.push('Placeholder braces are malformed. Use {{parameter_key}}.');
  }

  const declared = new Set<string>();
  for (const parameter of input.parameters) {
    const key = parameter.key.trim();
    if (!KEY.test(key)) {
      errors.push(`Invalid parameter key: ${key || '(empty)'}`);
      continue;
    }
    if (declared.has(key)) errors.push(`Parameter “${key}” is duplicated.`);
    declared.add(key);
  }
  for (const key of used) {
    if (!declared.has(key))
      errors.push(`Add {{${key}}} to the parameter metadata.`);
  }
  for (const key of declared) {
    if (!used.has(key)) errors.push(`Parameter “${key}” is not used in the template.`);
  }
  return [...new Set(errors)];
}

export function missingRequiredParameters(
  template: { parameters: TemplateParameter[] },
  values: Record<string, unknown>
): string[] {
  return template.parameters
    .filter(
      (parameter) =>
        parameter.required &&
        (values[parameter.key] === undefined ||
          values[parameter.key] === null ||
          String(values[parameter.key]).trim() === '')
    )
    .map((parameter) => parameter.key);
}
