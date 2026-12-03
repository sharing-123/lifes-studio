"""Designed PDF report. All free text is escaped before Paragraph rendering."""
import base64
import io
from xml.sax.saxutils import escape
from PIL import Image
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Flowable

FOREST = colors.HexColor('#16332b')
GOLD = colors.HexColor('#dbbf87')


class AnnotatedImage(Flowable):
    def __init__(self, data, annotations, selected_frame):
        super().__init__()
        image = Image.open(io.BytesIO(base64.b64decode(data.split(',',1)[1])))
        self.image = ImageReader(image)
        self.height = min(250, 350*image.height/image.width)
        self.width = self.height*image.width/image.height
        self.annotations = [a for a in annotations if a.get('frame') == selected_frame]

    def draw(self):
        self.canv.drawImage(self.image, 0, 0, width=self.width, height=self.height)
        for a in self.annotations:
            points = a.get('points', [])
            if len(points) < 2:
                continue
            path = self.canv.beginPath()
            path.moveTo(points[0]['x']*self.width,(1-points[0]['y'])*self.height)
            for point in points[1:]:
                path.lineTo(point['x']*self.width,(1-point['y'])*self.height)
            if a['kind']=='contour':
                path.close()
            self.canv.setStrokeColor(GOLD)
            self.canv.setLineWidth(1)
            self.canv.drawPath(path)


def case_pdf(case):
    out = io.BytesIO()
    doc = SimpleDocTemplate(out,pagesize=A4,rightMargin=44,leftMargin=44,topMargin=95,bottomMargin=55,
                            title='LIFES Studio | Research examination',author='LIFES Studio')
    normal = ParagraphStyle('normal',fontName='Helvetica',fontSize=9,leading=14,textColor=FOREST,spaceAfter=7,wordWrap='CJK')
    small = ParagraphStyle('small',parent=normal,fontSize=7.5,leading=11,textColor=colors.HexColor('#4f6355'))
    heading = ParagraphStyle('heading',parent=normal,fontName='Helvetica-Bold',fontSize=12,leading=16,spaceBefore=18,spaceAfter=10,keepWithNext=True)
    def p(value,style=normal):
        return Paragraph(escape(str(value)).replace('\n','<br/>'),style)
    def table(rows):
        tab = Table([[p(a,small),p(b)] for a,b in rows],colWidths=[145,355],hAlign='LEFT')
        tab.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('BOTTOMPADDING',(0,0),(-1,-1),6),('TOPPADDING',(0,0),(-1,-1),5),('LINEBELOW',(0,0),(-1,-1),.35,colors.HexColor('#d0d8cb'))]))
        return tab
    story = [p('Research examination / Telaah penelitian',heading),
             p('RESEARCH USE ONLY. Not a validated diagnostic report. No autonomous HF diagnosis or treatment recommendation.',small),Spacer(1,12),
             table([('Examination code',case['title']),('Examination ID',case['id']),('View / equipment',f"{case['view']} / {case['platform']}"),
                    ('Saved at (UTC)',case['created_at']),('Updated at (UTC)',case.get('updated_at',case['created_at'])),
                    ('Examiner review','Marked reviewed' if case['reviewed'] else 'Not yet marked reviewed')])]
    analysis=case['analysis']; media=analysis.get('media',{})
    selected=analysis.get('measurements',{}).get('selected_frame',0)
    if analysis.get('thumbnail'):
        preview_kind=analysis.get('measurements',{}).get('preview_kind','image_preview')
        caption='Research model overlay' if preview_kind=='research_model_overlay' else 'Image preview and manual annotations'
        story += [p(f'Selected frame {selected+1} / {caption}',heading),AnnotatedImage(analysis['thumbnail'],case['annotations'],selected),Spacer(1,10)]
        if analysis.get('source')=='published_a4c_cc_by_2':
            story.append(p('Published teaching video: Mars, Mikolavcic, Salobir and Podbregar (2010), Additional file 4. DOI 10.1186/1476-7120-8-27. CC BY 2.0. Cropped and padded, with original chamber labels retained. Not a validation cohort.',small))
    if media:
        story.append(p(f"Source: {media.get('kind','unknown')}, {media.get('width','?')} x {media.get('height','?')} px; {media.get('frame_count','?')} frames; {media.get('fps') or 'unknown'} fps.",small))
        if media.get('sha256'):
            story.append(p(f"Recorded media SHA-256: {media['sha256']}",small))
    qc=analysis.get('quality',{})
    if qc:
        story += [p('Technical image quality',heading),table([(key.replace('_',' ').capitalize(),qc.get(key,'-')) for key in ('status','brightness','contrast','sharpness','dynamic_range','frame_variation')])]
        story += [p(reason,small) for reason in qc.get('reasons',[])]
    items=analysis.get('measurements',{}).get('items',[])
    if items:
        story.append(p('Annotation geometry (frame-specific calibration)',heading))
        story.append(p('Computed from saved coordinates and declared source dimensions. Calibration is supplied by the reviewer; this does not verify anatomical accuracy.',small))
        for i,item in enumerate(items):
            length=item.get('length_mm'); area=item.get('area_mm2')
            text=f"{i+1}. {item.get('kind','annotation')}, frame {item.get('frame',0)+1}. Length/perimeter: "
            text+=f"{length:.2f} mm" if isinstance(length,(int,float)) else f"{item.get('length_px',0):.2f} px"
            if item.get('area_px2') is not None:
                text+=f"; area: {area:.2f} mm2" if isinstance(area,(int,float)) else f"; area: {item['area_px2']:.2f} px2"
            text+='; origin: '+('research model copy (editable)' if item.get('origin')=='research_model_copy' else 'manual annotation')
            story.append(p(text))
    inference=analysis.get('inference',{})
    story += [p('Model provenance and availability',heading),p(f"Status: {inference.get('status','unavailable')}. Model: {inference.get('model','LIFES weights not supplied')}.")]
    story.append(p('Saved model summaries and acquisition declarations are client-supplied records, not a server-signed clinical result. A review checkbox is a workflow marker, not diagnostic approval.',small))
    if inference.get('input_sha256'):
        story.append(p(f"Recorded inference input SHA-256: {inference['input_sha256']}",small))
    if inference.get('model_sha256'):
        story.append(p(f"Recorded model SHA-256: {inference['model_sha256']}",small))
    if 'ef_model_output_pct' in inference:
        story.append(p(f"Experimental research model LVEF output: {inference['ef_model_output_pct']}%. This is not a clinical LVEF measurement or a heart failure diagnosis."))
    screening=inference.get('screening')
    if isinstance(screening,dict):
        story.append(p(f"Research screening flag: {screening.get('label_en','')} Method: {inference.get('ef_method') or 'not computable'}. Segmentation confidence: {inference.get('segmentation_confidence','-')}."))
    quant=inference.get('quant')
    if isinstance(quant,dict) and isinstance(quant.get('views'),dict):
        units=quant.get('units') if isinstance(quant.get('units'),dict) else {}
        unit=lambda k: str(units.get(k,''))
        story.append(p('Quantitative measurements (derived from model masks)',heading))
        volumes=quant.get('volumes')
        if isinstance(volumes,dict):
            story.append(p(f"{volumes.get('method','')} EDV {volumes.get('edv','-')} {unit('volume')}; ESV {volumes.get('esv','-')} {unit('volume')}; SV {volumes.get('sv','-')} {unit('volume')}; geometric disk EF {quant.get('ef_geometric','-')}%."))
        for name,block in list(quant['views'].items())[:2]:
            if not isinstance(block,dict): continue
            for phase in ('ed','es'):
                v=block.get(phase)
                if not isinstance(v,dict): continue
                story.append(p(f"{name} {phase.upper()}: area {v.get('area','-')} {unit('area')}; long axis {v.get('length','-')} {unit('length')}; diameters basal/mid/apical {v.get('basal_diameter','-')} / {v.get('mid_diameter','-')} / {v.get('apical_diameter','-')} {unit('length')}.",small))
            story.append(p(f"{name}: single-plane EF {block.get('ef_single_plane','-')}%; area change {block.get('fac_pct','-')}%; long-axis shortening {block.get('long_axis_shortening_pct','-')}%.",small))
    advice=inference.get('recommendation')
    if isinstance(advice,dict):
        story.append(p('Suggested next steps (rule-based, to be judged by the examining doctor)',heading))
        story.append(p(str(advice.get('headline',''))[:400]))
        steps=advice.get('steps') if isinstance(advice.get('steps'),list) else []
        story += [p(f"{n}. {str(s)[:400]}",small) for n,s in enumerate(steps[:12],1)]
        story.append(p(str(advice.get('basis',''))[:600],small))
    if inference.get('reason'):
        story.append(p(inference['reason'],small))
    story += [p(w,small) for w in inference.get('warnings',[])]
    story += [p('Reviewer notes / Catatan pemeriksa',heading),p(case['notes'] or 'No reviewer notes.'),
              p('Limits of this report',heading),p('Technical QC does not establish cardiac anatomy or diagnostic adequacy. Manual 2D geometry is not ventricular volume or LVEF. Published study metrics describe recorded cine loops, not validation of this application. Original prediction records lack patient linkage. Prospective validation is required.',small)]
    def page(canvas,document):
        canvas.saveState();w,h=A4
        canvas.setFillColor(FOREST);canvas.rect(0,h-75,w,75,fill=1,stroke=0)
        canvas.setFillColor(GOLD);canvas.setFont('Helvetica-Bold',22);canvas.drawString(44,h-46,'LIFES studio')
        canvas.setFont('Helvetica',8);canvas.drawRightString(w-44,h-44,'Cardiac ultrasound / Research')
        canvas.setFillColor(colors.HexColor('#617565'));canvas.setFont('Helvetica',7)
        canvas.drawString(44,30,'Research examination. Physician interpretation required.');canvas.drawRightString(w-44,30,str(document.page));canvas.restoreState()
    doc.build(story,onFirstPage=page,onLaterPages=page)
    return out.getvalue()
