const GENEROS_EM_PORTUGUES: Record<string, string> = {
  action: 'Ação',
  adventure: 'Aventura',
  animation: 'Animação',
  comedy: 'Comédia',
  crime: 'Crime',
  documentary: 'Documentário',
  drama: 'Drama',
  family: 'Família',
  fantasy: 'Fantasia',
  history: 'História',
  horror: 'Terror',
  music: 'Música',
  mystery: 'Mistério',
  romance: 'Romance',
  'science fiction': 'Ficção científica',
  'tv movie': 'Filme para TV',
  thriller: 'Suspense',
  war: 'Guerra',
  western: 'Faroeste',
}

export function generoEmPortugues(nome: string): string {
  return GENEROS_EM_PORTUGUES[nome.trim().toLocaleLowerCase('en')] ?? nome
}
