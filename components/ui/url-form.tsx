import { useId, type ReactElement } from 'react';
import { SubmitButton } from './button';

/**
 * The address field: a plain GET form to `/report` (U1). The field is `type="text"`, not
 * `url`, because Botside accepts an address without a scheme, such as `example.com`.
 */
export function UrlForm(props: {
  label?: string;
  submitLabel?: string;
  defaultValue?: string;
  hidden?: Record<string, string>;
}): ReactElement {
  const id = useId();
  return (
    <form data-ui="url-form" method="get" action="/report">
      <label htmlFor={id}>{props.label ?? 'Page address'}</label>
      <div data-part="box">
        <input
          id={id}
          name="url"
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          required
          placeholder="your-store.example/products/…"
          defaultValue={props.defaultValue}
        />
        <SubmitButton>{props.submitLabel ?? 'Audit this page'}</SubmitButton>
      </div>
      {Object.entries(props.hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </form>
  );
}
