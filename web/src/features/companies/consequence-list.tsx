/** What happens when a membership is over, and how to come back. */
export function ConsequenceList({ items, after }: { items: (string | false)[]; after: string }) {
  return (
    <>
      <ul className="list-disc space-y-2 ps-5">
        {items.map((item) => item !== false && <li key={item}>{item}</li>)}
      </ul>
      <p className="mt-4">{after}</p>
    </>
  );
}
