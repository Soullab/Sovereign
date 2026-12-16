import * as ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import { pc3Paragraphs } from '@/app/writers-studio/full-redesign/liveWriteAdapter';

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');


function findNode(source: string, predicate: (node: ts.Node) => boolean): {file: ts.SourceFile; node: ts.Node} {
  const file=ts.createSourceFile('review.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const found:ts.Node[]=[];
  const visit=(node:ts.Node)=>{if(predicate(node))found.push(node);ts.forEachChild(node,visit);};visit(file);
  expect(found).toHaveLength(1);return {file,node:found[0]!};
}
function evaluateExpression(expression: string, bindings: Record<string, unknown>): any {
  const output=ts.transpileModule('const actual = '+expression+';',{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const requireOnlyJsx=(name:string)=>{if(name!=='react/jsx-runtime')throw Error('Unexpected review import '+name);return require(name);};
  return Function('require','exports',...Object.keys(bindings),output+';return actual;')(requireOnlyJsx,{},...Object.values(bindings));
}

describe('Writer Studio immediate manuscript-selection support', () => {
  const writeView = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');
  const developView = read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx');
  const developController = read('app/dev/writers-studio-pc3-live/P4R1DevelopController.tsx');
  const writeRoom = read('app/writers-studio/full-redesign/WriteRoom.tsx');
  const css = read('app/dev/writers-studio-full-redesign-review/full-redesign-review.css');

  it('keeps blank lines as paragraph boundaries while reflowing PDF hard wraps inside them', () => {
    expect(pc3Paragraphs('first hard\nwrap\n \nsecond')).toEqual(['first hard\nwrap', 'second']);
  });

  it('typesets prose at a readable measure with visible paragraph rhythm', () => {
    expect(css).toContain('.fr-write-editor {');
    expect(css).toContain('white-space: normal');
    expect(css).toContain('.fr-write-editor p { margin: 0 0 30px;');
    expect(css).toContain("p[data-write-block='epigraph']");
    expect(css).toContain("p[data-write-block='subhead']");
  });

  it('⭐ founder 2026-12-14: going to another place never closes the conversation, asks anything, or reselects where the writer already is', () => {
    const {file,node}=findNode(writeView,n=>ts.isVariableDeclaration(n)&&n.name.getText()==='go');
    const callback=((node as ts.VariableDeclaration).initializer as ts.CallExpression).arguments[0]!.getText(file);
    const goToSection=jest.fn(),onFocusSection=jest.fn();
    let deferred:(()=>void)|null=null;
    const requestCraftDeparture=jest.fn((_label:string,act:()=>void)=>{deferred=act;});
    const props={writing:{activeId:'current',goToSection},context:{sections:[{draftSectionId:'current'},{draftSectionId:'next'}]},onFocusSection};
    /* No conversation binding is supplied: touching one would throw. */
    const go=evaluateExpression(callback,{props,requestCraftDeparture});
    go('current');expect(requestCraftDeparture).not.toHaveBeenCalled();expect(goToSection).not.toHaveBeenCalled();
    go('next');expect(requestCraftDeparture).toHaveBeenCalledTimes(1);expect(goToSection).not.toHaveBeenCalled();
    (deferred as unknown as ()=>void)();
    expect(goToSection).toHaveBeenCalledWith('next');expect(onFocusSection).toHaveBeenCalledWith('next');
    goToSection.mockClear();
    go('next');props.context.sections=[{draftSectionId:'current'}];(deferred as unknown as ()=>void)();
    expect(goToSection).not.toHaveBeenCalled();
    requestCraftDeparture.mockClear();go(null);expect(requestCraftDeparture).not.toHaveBeenCalled();
    expect(writeRoom).toContain('if (onOpenChapter) {');
    expect(writeRoom).toContain('onOpenChapter(c.id);');
    expect(writeView).toContain('WRITE_RELATIONAL_GEOMETRY');
    /* Founder 2026-12-14: choosing a place opens the place. No card about it appears in MAIA's column. */
    expect(writeView).not.toContain('data-write-locus-support');
  });

  it('turns a Develop rail choice into the actual selected scope', () => {
    expect(developController).toContain("if (chapter?.root.draftSectionId === sectionId && chapter.sections.length)");
    expect(developController).toContain("kind: 'chapter'");
    expect(developController).toContain("kind: 'section'");
  });

  it('uses the relational locus overlay for subsections but lets chapter roots reveal chapter review', () => {
    expect(developView).toContain('const selectsChapterRoot = chapter?.root.draftSectionId === sectionId');
    expect(developView).toContain('setRailSelectionId(selectsChapterRoot ? null : sectionId)');
    expect(developView).toContain('ChapterReviewPanel own it');
    expect(developView).toContain('data-develop-locus=');
    expect(developView).toContain('Chapter selected');
    expect(developView).toContain('Section selected');
    /* MAIA's column no longer restates the place or offers a menu of lenses (founder 2026-12-14). */
    expect(developView).not.toContain('data-develop-locus-support=');
    expect(developView).not.toContain('I’m with you in this');
    expect(developView).toContain('Talk with MAIA');
    expect(developView).toContain('onSection={selectManuscriptLocus}');
  });
});
