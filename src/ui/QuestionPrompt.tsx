import type { PromptCondition, Question } from '../core/trainer'

function Condition({ condition }: { condition: PromptCondition }) {
  return condition.items
    ? <><strong>{condition.text}</strong><ul>{condition.items.map((item, index) => <li key={index}><Condition condition={item} /></li>)}</ul></>
    : <>{condition.text}</>
}

export function QuestionPrompt({ question, id }: { question: Question; id?: string }) {
  const { layout } = question
  if (!layout) return <p id={id} className={question.presentation ?? 'prompt'}>{question.prompt}</p>
  return <div id={id} className="question-copy">
    <p className="question-setup">{layout.setup}</p>
    {layout.given && <div className="question-given">
      <p className="question-label">Given</p>
      <Condition condition={layout.given} />
    </div>}
    <div>
      <p className="question-ask">{layout.ask}</p>
      {layout.event && <Condition condition={layout.event} />}
    </div>
  </div>
}
