export type ScenarioAction='CLICK'|'FILL'|'ASSERT'
export type ScenarioExpectation='VISIBLE'|'HIDDEN'|'TEXT'|'VALUE'|'URL'|'EXPANDED'|'COLLAPSED'|'CHECKED'|'UNCHECKED'
export interface ScenarioStep {action:ScenarioAction;selector:string;value:string|null;expectation:ScenarioExpectation;expectedSelector:string;expected:string|null;timeoutMs:number}
export interface TestProfile {mode:'READ_ONLY'|'TEST_ENVIRONMENT';writes:{method:string;path:string}[]}
export interface Scenario {id:number;name:string;version:number;stale:boolean;startPath:string;steps:ScenarioStep[];profile?:TestProfile}
export interface ScenarioSnapshot {id:number;name:string;version:number;startPath:string;steps:ScenarioStep[];profile?:TestProfile;requirements?:{id:number;title:string;description:string;version:number;taskPath:string;stepNumbers:number[]}[]}
export const expectationKeys:Record<ScenarioExpectation,string>={VISIBLE:'הרכיב מוצג',HIDDEN:'הרכיב מוסתר או אינו קיים',TEXT:'הרכיב מציג טקסט שמכיל',VALUE:'ערך השדה שווה',URL:'הכתובת שווה לנתיב',EXPANDED:'הרכיב מורחב',COLLAPSED:'הרכיב מכווץ',CHECKED:'הרכיב מסומן',UNCHECKED:'הרכיב אינו מסומן'}
export const scenarioActionKeys:Record<ScenarioAction,string>={CLICK:'לחיצה',FILL:'הקלדת ערך',ASSERT:'בדיקת ציפייה בלבד'}
