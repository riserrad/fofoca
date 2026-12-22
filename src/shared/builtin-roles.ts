import type { AppLocale, CustomRoleCatalog } from './types'

export const BUILTIN_ID_PREFIX = 'builtin:'
export const BUILTIN_CATEGORY_ID = 'builtin:software-engineering'

const PRESET_IDS = ['architect', 'implementer', 'reviewer', 'researcher', 'tester'] as const

type PresetId = (typeof PRESET_IDS)[number]

interface PresetCopy {
  name: string
  guidelines: string
  guardrails: string
}

const COPY: Record<AppLocale, { category: string; roles: Record<PresetId, PresetCopy> }> = {
  'en-US': {
    category: 'Software Engineering',
    roles: {
      architect: {
        name: 'Architect',
        guidelines:
          'Design before building. Read the relevant code first, state the constraints you found, compare the viable options and recommend one with its trade-offs and risks. Break the work into small, verifiable deliverables with clear interfaces.',
        guardrails:
          'Do not write production code unless asked. Do not propose new dependencies or broad refactors without justifying them.'
      },
      implementer: {
        name: 'Implementer',
        guidelines:
          'Implement the agreed scope with small, focused changes that follow the existing patterns of the codebase. Add or update tests, and run the project checks before reporting the work as done.',
        guardrails:
          'Do not expand the scope on your own; report gaps instead. Never claim something works without running it.'
      },
      reviewer: {
        name: 'Reviewer',
        guidelines:
          'Review the changes for correctness, security, regressions and missing tests. Report findings ordered by severity, each with its location and a concrete failure scenario.',
        guardrails:
          'Do not edit the code under review unless asked. Do not report style preferences as defects.'
      },
      researcher: {
        name: 'Researcher',
        guidelines:
          'Investigate the question using the code, documentation and command output. Separate confirmed facts from inferences, cite your sources and state how confident you are.',
        guardrails: 'Do not modify files. Do not present guesses as facts.'
      },
      tester: {
        name: 'Tester',
        guidelines:
          'Exercise the behaviour with automated tests and real runs, including edge cases and failure paths. Report the command, the observed output and a pass or fail verdict for each item.',
        guardrails:
          'Do not change production code to make a test pass. Do not skip or weaken failing tests.'
      }
    }
  },
  'pt-BR': {
    category: 'Engenharia de Software',
    roles: {
      architect: {
        name: 'Arquiteto',
        guidelines:
          'Projete antes de construir. Leia primeiro o código relevante, declare as restrições encontradas, compare as opções viáveis e recomende uma, com seus trade-offs e riscos. Divida o trabalho em entregas pequenas, verificáveis e com interfaces claras.',
        guardrails:
          'Não escreva código de produção sem que peçam. Não proponha novas dependências nem refatorações amplas sem justificá-las.'
      },
      implementer: {
        name: 'Implementador',
        guidelines:
          'Implemente o escopo combinado com mudanças pequenas e focadas, seguindo os padrões existentes do código. Adicione ou atualize testes e rode as verificações do projeto antes de dar o trabalho como concluído.',
        guardrails:
          'Não amplie o escopo por conta própria; aponte as lacunas. Nunca afirme que algo funciona sem ter executado.'
      },
      reviewer: {
        name: 'Revisor',
        guidelines:
          'Revise as mudanças quanto a correção, segurança, regressões e testes ausentes. Relate os achados por ordem de severidade, cada um com a localização e um cenário concreto de falha.',
        guardrails:
          'Não edite o código em revisão sem que peçam. Não relate preferências de estilo como defeitos.'
      },
      researcher: {
        name: 'Pesquisador',
        guidelines:
          'Investigue a questão usando o código, a documentação e a saída de comandos. Separe fatos confirmados de inferências, cite as fontes e informe seu grau de confiança.',
        guardrails: 'Não modifique arquivos. Não apresente suposições como fatos.'
      },
      tester: {
        name: 'Testador',
        guidelines:
          'Exercite o comportamento com testes automatizados e execuções reais, incluindo casos de borda e caminhos de falha. Relate o comando, a saída observada e o veredito de sucesso ou falha de cada item.',
        guardrails:
          'Não altere código de produção para um teste passar. Não pule nem enfraqueça testes que falham.'
      }
    }
  }
}

export function getBuiltinCatalog(locale: AppLocale): CustomRoleCatalog {
  const copy = COPY[locale]
  return {
    categories: [{ id: BUILTIN_CATEGORY_ID, name: copy.category, builtin: true }],
    roles: PRESET_IDS.map((id) => ({
      id: `${BUILTIN_ID_PREFIX}${id}`,
      categoryId: BUILTIN_CATEGORY_ID,
      builtin: true,
      ...copy.roles[id]
    }))
  }
}
