// No translation provider is configured. Never substitute a guessed translation.
export type TranslationResult={status:'unavailable';message:string}|{status:'translated';arabic:string};
export async function translateToArabic(_word:string,_sentenceContext:string):Promise<TranslationResult>{
 return {status:'unavailable',message:'Quick Translate is unavailable. No translation provider is connected yet.'};
}