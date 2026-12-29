import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPptxSlideRenderPlans,
  decodeXmlEntities,
  encodeCanvasHighQuality,
  normalizeZipEntryPath,
  parsePresentationOrderAndSize,
  parseRelationshipsXml,
  parseThemePalette,
  renderPptxSlidesToExtractedSlides,
  resolveOoxmlRelationshipTarget,
} from './pptxCanvasRenderer';

test('decodeXmlEntities and path helpers normalize OOXML targets cleanly', () => {
  assert.equal(decodeXmlEntities('A &amp; B &lt;3&gt; &quot;Fe&quot; &apos;ok&#39;&#x21;'), 'A & B <3> "Fe" \'ok\'!');
  assert.equal(normalizeZipEntryPath('/ppt/slides/../media/image1.png'), 'ppt/media/image1.png');
  assert.equal(
    resolveOoxmlRelationshipTarget('ppt/slides/slide1.xml', '../slideLayouts/slideLayout2.xml'),
    'ppt/slideLayouts/slideLayout2.xml'
  );
  assert.equal(
    resolveOoxmlRelationshipTarget('ppt/presentation.xml', 'slides/slide3.xml'),
    'ppt/slides/slide3.xml'
  );
});

test('parsePresentationOrderAndSize respects sldIdLst sequence and custom slide size', () => {
  const presXml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst>
        <p:sldId id="258" r:id="rId3"/>
        <p:sldId id="256" r:id="rId1"/>
        <p:sldId id="257" r:id="rId2"/>
      </p:sldIdLst>
      <p:sldSz cx="9144000" cy="6858000" type="screen4x3"/>
    </p:presentation>`;
  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
      <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide3.xml"/>
    </Relationships>`;

  const rels = parseRelationshipsXml(relsXml, 'ppt/presentation.xml');
  const parsed = parsePresentationOrderAndSize(presXml, rels, [
    'ppt/slides/slide1.xml',
    'ppt/slides/slide2.xml',
    'ppt/slides/slide3.xml',
  ]);

  assert.deepEqual(parsed.orderedSlidePaths, [
    'ppt/slides/slide3.xml',
    'ppt/slides/slide1.xml',
    'ppt/slides/slide2.xml',
  ]);
  assert.equal(parsed.slideWidthEmu, 9_144_000);
  assert.equal(parsed.slideHeightEmu, 6_858_000);
});

test('buildPptxSlideRenderPlans resolves theme palette, master/layout inheritance, shapes, images, tables, and speaker notes', () => {
  const themeXml = `<?xml version="1.0" encoding="UTF-8"?>
    <a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <a:themeElements>
        <a:clrScheme name="Church">
          <a:dk1><a:srgbClr val="101828"/></a:dk1>
          <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
          <a:dk2><a:srgbClr val="1E293B"/></a:dk2>
          <a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>
          <a:accent1><a:srgbClr val="D97706"/></a:accent1>
          <a:accent2><a:srgbClr val="0F766E"/></a:accent2>
        </a:clrScheme>
      </a:themeElements>
    </a:theme>`;

  const masterXml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld>
        <p:bg>
          <p:bgPr>
            <a:solidFill><a:schemeClr val="dk1"/></a:solidFill>
          </p:bgPr>
        </p:bg>
        <p:spTree>
          <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
          <p:grpSpPr/>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="2" name="Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
            <p:spPr>
              <a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="180000"/></a:xfrm>
              <a:prstGeom prst="rect"/>
              <a:solidFill><a:schemeClr val="accent1"/></a:solidFill>
            </p:spPr>
          </p:sp>
        </p:spTree>
      </p:cSld>
      <p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2"/>
    </p:sldMaster>`;

  const layoutXml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
    </p:sldLayout>`;

  const slide1Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:cSld>
        <p:bg>
          <p:bgPr>
            <a:gradFill>
              <a:gsLst>
                <a:gs pos="0"><a:srgbClr val="0B1220"/></a:gs>
                <a:gs pos="100000"><a:srgbClr val="1E293B"/></a:gs>
              </a:gsLst>
              <a:lin ang="5400000" scaled="1"/>
            </a:gradFill>
          </p:bgPr>
        </p:bg>
        <p:spTree>
          <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
          <p:grpSpPr/>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr>
            <p:spPr><a:xfrm><a:off x="600000" y="900000"/><a:ext cx="8000000" cy="1400000"/></a:xfrm></p:spPr>
            <p:txBody>
              <a:bodyPr anchor="ctr"/>
              <a:p><a:pPr algn="l"/><a:r><a:rPr sz="4400" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>A Fé Que Move Montanhas</a:t></a:r></a:p>
            </p:txBody>
          </p:sp>
          <p:grpSp>
            <p:nvGrpSpPr><p:cNvPr id="3" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
            <p:grpSpPr>
              <a:xfrm>
                <a:off x="600000" y="2500000"/><a:ext cx="6000000" cy="2400000"/>
                <a:chOff x="0" y="0"/><a:chExt cx="6000000" cy="2400000"/>
              </a:xfrm>
            </p:grpSpPr>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="4" name="Card"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="0" y="0"/><a:ext cx="6000000" cy="2400000"/></a:xfrm>
                <a:prstGeom prst="roundRect"/>
                <a:solidFill><a:schemeClr val="accent1"/></a:solidFill>
              </p:spPr>
              <p:txBody>
                <a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="2400"/><a:t>Hebreus 11:1</a:t></a:r></a:p>
              </p:txBody>
            </p:sp>
          </p:grpSp>
          <p:pic>
            <p:nvPicPr><p:cNvPr id="5" name="Emblem"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
            <p:blipFill>
              <a:blip r:embed="rImg1"/>
              <a:srcRect l="10000" t="0" r="10000" b="0"/>
            </p:blipFill>
            <p:spPr><a:xfrm><a:off x="7200000" y="2500000"/><a:ext cx="4000000" cy="2400000"/></a:xfrm></p:spPr>
          </p:pic>
          <p:graphicFrame>
            <p:nvGraphicFramePr><p:cNvPr id="6" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
            <p:xfrm><a:off x="600000" y="5100000"/><a:ext cx="10600000" cy="1100000"/></p:xfrm>
            <a:graphic>
              <a:graphicData>
                <a:tbl>
                  <a:tblGrid><a:gridCol w="5300000"/><a:gridCol w="5300000"/></a:tblGrid>
                  <a:tr h="1100000">
                    <a:tc><a:txBody><a:p><a:r><a:t>Coluna A</a:t></a:r></a:p></a:txBody></a:tc>
                    <a:tc><a:txBody><a:p><a:r><a:t>Coluna B</a:t></a:r></a:p></a:txBody></a:tc>
                  </a:tr>
                </a:tbl>
              </a:graphicData>
            </a:graphic>
          </p:graphicFrame>
        </p:spTree>
      </p:cSld>
    </p:sld>`;

  const slide1Rels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rLay" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
      <Relationship Id="rNote" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      <Relationship Id="rImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/emblem.png"/>
    </Relationships>`;

  const layout1Rels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rMas" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
    </Relationships>`;

  const master1Rels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rThm" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
    </Relationships>`;

  const notes1Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp><p:txBody><a:p><a:r><a:t>Nota importante para o pregador no púlpito.</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld>
    </p:notes>`;

  // Slide 2: full-bleed single photo slide
  const slide2Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" showMasterSp="0">
      <p:cSld>
        <p:spTree>
          <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
          <p:grpSpPr/>
          <p:pic>
            <p:nvPicPr><p:cNvPr id="2" name="FullPhoto"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="rFull"/></p:blipFill>
            <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm></p:spPr>
          </p:pic>
        </p:spTree>
      </p:cSld>
    </p:sld>`;
  const slide2Rels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rLay" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
      <Relationship Id="rFull" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/fullslide.jpg"/>
    </Relationships>`;

  const xmlEntries = new Map<string, string>([
    ['ppt/theme/theme1.xml', themeXml],
    ['ppt/slideMasters/slideMaster1.xml', masterXml],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', master1Rels],
    ['ppt/slideLayouts/slideLayout1.xml', layoutXml],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', layout1Rels],
    ['ppt/slides/slide1.xml', slide1Xml],
    ['ppt/slides/_rels/slide1.xml.rels', slide1Rels],
    ['ppt/notesSlides/notesSlide1.xml', notes1Xml],
    ['ppt/slides/slide2.xml', slide2Xml],
    ['ppt/slides/_rels/slide2.xml.rels', slide2Rels],
  ]);

  const palette = parseThemePalette(themeXml, masterXml);
  assert.equal(palette.colors.accent1, '#D97706');

  const plans = buildPptxSlideRenderPlans({
    xmlEntries,
    availableMediaKeys: new Set(['ppt/media/emblem.png', 'ppt/media/fullslide.jpg']),
  });

  assert.equal(plans.length, 2);

  // Slide 1 verification
  const p1 = plans[0];
  assert.equal(p1.title, 'A Fé Que Move Montanhas');
  assert.equal(p1.background.type, 'gradient');
  assert.equal(p1.notesText, 'Nota importante para o pregador no púlpito.');
  assert.equal(p1.singleFullBleedMediaKey, undefined);

  const masterBar = p1.elements.find((e) => e.kind === 'shape' && e.fill.type === 'solid' && e.fill.color === '#D97706' && !e.textBody);
  assert.ok(masterBar, 'should inherit master shape bar');

  const groupCard = p1.elements.find((e) => e.kind === 'shape' && e.geometry === 'roundRect' && e.textBody);
  assert.ok(groupCard && groupCard.kind === 'shape');
  assert.equal(groupCard.transform.x, 600_000);
  assert.equal(groupCard.transform.y, 2_500_000);
  assert.equal(groupCard.textBody?.paragraphs[0].bullet, '•');

  const croppedPic = p1.elements.find((e) => e.kind === 'image');
  assert.ok(croppedPic && croppedPic.kind === 'image');
  assert.equal(croppedPic.mediaKey, 'ppt/media/emblem.png');
  assert.equal(croppedPic.crop?.l, 0.1);
  assert.equal(croppedPic.crop?.r, 0.1);

  const tableEl = p1.elements.find((e) => e.kind === 'table');
  assert.ok(tableEl && tableEl.kind === 'table');
  assert.equal(tableEl.transform.x, 600_000);
  assert.equal(tableEl.transform.y, 5_100_000);
  assert.equal(tableEl.rows[0].cells[0].textBody?.paragraphs[0].runs[0].text, 'Coluna A');
  assert.equal(tableEl.rows[0].cells[1].textBody?.paragraphs[0].runs[0].text, 'Coluna B');

  // Slide 2 verification (showMasterSp="0" + single full-bleed photo)
  const p2 = plans[1];
  assert.equal(p2.singleFullBleedMediaKey, 'ppt/media/fullslide.jpg');
  assert.equal(p2.elements.length, 1);
  assert.equal(p2.elements[0].kind, 'image');
});

test('renderPptxSlidesToExtractedSlides preserves original >190KB full-bleed slide bytes in high-quality mode', async () => {
  const presXml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
      <p:sldSz cx="12192000" cy="6858000"/>
    </p:presentation>`;
  const presRels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
    </Relationships>`;
  const slideXml = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" showMasterSp="0">
      <p:cSld>
        <p:spTree>
          <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
          <p:grpSpPr/>
          <p:pic>
            <p:nvPicPr><p:cNvPr id="2" name="FullHD"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="rImg"/></p:blipFill>
            <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm></p:spPr>
          </p:pic>
        </p:spTree>
      </p:cSld>
    </p:sld>`;
  const slideRels = `<?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/fullhd.png"/>
    </Relationships>`;

  const rawLargePng = new Uint8Array(250_000).fill(0xab);
  const xmlEntries = new Map<string, string>([
    ['ppt/presentation.xml', presXml],
    ['ppt/_rels/presentation.xml.rels', presRels],
    ['ppt/slides/slide1.xml', slideXml],
    ['ppt/slides/_rels/slide1.xml.rels', slideRels],
  ]);
  const mediaEntries = new Map<string, Uint8Array>([['ppt/media/fullhd.png', rawLargePng]]);

  const result = await renderPptxSlidesToExtractedSlides({
    xmlEntries,
    mediaEntries,
    includeImages: true,
    maxDataUrlChars: 190_000,
    preserveHighQuality: true,
  });

  assert.equal(result.originalSlides.length, 1);
  assert.ok(result.originalSlides[0].imageDataUrl?.startsWith('data:image/png;base64,'));
  assert.ok(
    (result.originalSlides[0].imageDataUrl?.length || 0) > 300_000,
    'expected lossless full-size data URL without 190KB crushing'
  );
});

test('encodeCanvasHighQuality keeps lossless PNG when reasonable and falls back to high-quality WebP', () => {
  const smallPng = 'data:image/png;base64,' + 'A'.repeat(1000);
  const fakeSmallCanvas = {
    toDataURL: (mime: string) => (mime === 'image/png' ? smallPng : 'data:image/webp;base64,BBB'),
  } as unknown as HTMLCanvasElement;
  assert.equal(encodeCanvasHighQuality(fakeSmallCanvas), smallPng);

  const hugePng = 'data:image/png;base64,' + 'A'.repeat(5_000_000);
  const highWebp = 'data:image/webp;base64,' + 'B'.repeat(400_000);
  const fakeHugeCanvas = {
    toDataURL: (mime: string, q?: number) => {
      if (mime === 'image/png') return hugePng;
      if (mime === 'image/webp' && q === 0.95) return highWebp;
      return 'data:image/jpeg;base64,CCC';
    },
  } as unknown as HTMLCanvasElement;
  assert.equal(encodeCanvasHighQuality(fakeHugeCanvas), highWebp);
});
