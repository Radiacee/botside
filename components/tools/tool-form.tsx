import { useId, type ReactElement, type ReactNode } from 'react';
import { SubmitButton } from '@/components/ui/button';
import { platformName } from '@/lib/fixes/vocabulary';
import { PLATFORMS, type Platform } from '@/lib/ids';

const LEGEND = 'label-mono mb-3 text-ink-2';

/**
 * A tool's form: a plain `<form method="get">` to the tool's own page, so it works without
 * JavaScript and its result has an address. The fields sit in one fieldset under `legend`.
 */
export function ToolForm(props: {
  action: string;
  legend: string;
  children: ReactNode;
}): ReactElement {
  return (
    <form
      data-ui="tool-form"
      method="get"
      action={props.action}
      className="pb-2"
    >
      <fieldset className="grid gap-6">
        <legend className="mb-5 text-[1.125rem] font-bold">
          {props.legend}
        </legend>
        {props.children}
      </fieldset>
      <div className="mt-7">
        <SubmitButton>Generate</SubmitButton>
      </div>
    </form>
  );
}

/** A labelled group of radio buttons; the option whose value is `value` is checked. */
export function RadioField(props: {
  name: string;
  legend: string;
  value: string;
  options: readonly { value: string; label: string }[];
}): ReactElement {
  const id = useId();
  return (
    <fieldset data-part="field">
      <legend className={LEGEND}>{props.legend}</legend>
      <div className="flex flex-wrap gap-2">
        {props.options.map((option) => {
          const optionId = `${id}-${option.value}`;
          return (
            <label
              key={option.value}
              htmlFor={optionId}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xs border border-rule-strong bg-paper px-3.5 py-2 has-checked:border-ink has-checked:bg-paper-2 has-checked:font-semibold hover:bg-paper-2"
            >
              <input
                id={optionId}
                type="radio"
                name={props.name}
                value={option.value}
                defaultChecked={option.value === props.value}
                className="size-4 accent-signal-ink"
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The five platforms, by name, as radio buttons named `platform`. */
export function PlatformField(props: { value: Platform }): ReactElement {
  return (
    <RadioField
      name="platform"
      legend="Platform"
      value={props.value}
      options={PLATFORMS.map((platform) => ({
        value: platform,
        label: platformName(platform),
      }))}
    />
  );
}

/** An optional labelled text field, with an optional note under it that the field points to. */
export function TextField(props: {
  name: string;
  label: string;
  defaultValue: string;
  placeholder?: string;
  note?: string;
}): ReactElement {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div data-part="field">
      <label htmlFor={id} className={`block ${LEGEND}`}>
        {props.label}
      </label>
      <input
        id={id}
        name={props.name}
        type="text"
        inputMode="url"
        autoComplete="url"
        autoCapitalize="none"
        spellCheck={false}
        defaultValue={props.defaultValue}
        placeholder={props.placeholder}
        aria-describedby={props.note === undefined ? undefined : noteId}
        className="min-h-11 w-full max-w-[32rem] rounded-xs border-[1.5px] border-rule-strong bg-paper px-3.5 py-2 font-mono text-base placeholder:text-ink-3 focus-visible:border-ink"
      />
      {props.note === undefined ? null : (
        <p id={noteId} data-part="note" className="mt-2 text-ink-2">
          {props.note}
        </p>
      )}
    </div>
  );
}
