"""Synthetic, offline smoke tests. Run with python3 -B."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("guide_annotations",Path(__file__).with_name("suggest-annotations.py"))
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

TEXT="Verify the posted opening hours at the venue before sending any invitations."
REPLY={"page":1,"en":"Check the venue schedule before inviting attendees.",
       "es":"Comprueba el horario del recinto antes de invitar a los asistentes."}


def synthetic_pdf(path):
    text=("BT /F1 12 Tf 50 700 Td ("+TEXT+") Tj ET").encode()
    objects=[b"<< /Type /Catalog /Pages 2 0 R >>",b"<< /Type /Pages /Count 2 /Kids [3 0 R 6 0 R] >>",
             b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
             b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
             b"<< /Length "+str(len(text)).encode()+b" >>\nstream\n"+text+b"\nendstream",
             b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << >> >>"]
    data=bytearray(b"%PDF-1.4\n");positions=[0]
    for i,body in enumerate(objects,1):
        positions.append(len(data));data.extend(f"{i} 0 obj\n".encode()+body+b"\nendobj\n")
    xr=len(data);data.extend(b"xref\n0 7\n0000000000 65535 f \n")
    for n in positions[1:]:data.extend(f"{n:010d} 00000 n \n".encode())
    data.extend(f"trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n{xr}\n%%EOF\n".encode());path.write_bytes(data)


class TestAnnotations(unittest.TestCase):
    def test_private_draft_to_reviewed_importer_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            pdf=Path(tmp)/"synthetic.pdf";synthetic_pdf(pdf)
            draft=Path(tmp)/"draft.json";out=Path(tmp)/"checked.json"
            prompts=[]
            def rpc(path,body=None):
                if path=="/api/tags":return {"models":[{"name":mod.MODEL}]}
                if path=="/api/show":return {"details":{"format":"gguf"}}
                self.assertEqual(path,"/api/chat")
                prompts.append(json.loads(body["messages"][1]["content"]))
                return {"message":{"content":json.dumps(REPLY)}}
            log=io.StringIO()
            with patch.object(mod,"rpc",side_effect=rpc), contextlib.redirect_stdout(log):
                mod.main(["--pdf",str(pdf),"--pages","1-2","--output",str(draft)])
            self.assertEqual(prompts,[{"page":1,"pageText":TEXT}])
            self.assertNotIn(TEXT,log.getvalue());self.assertNotIn(TEXT,draft.read_text())
            self.assertEqual(draft.stat().st_mode & 0o777,0o600)
            d=json.loads(draft.read_text());self.assertIsInstance(d,dict) # importer requires a list
            self.assertEqual(d["status"],"DRAFT_REQUIRES_HUMAN_REVIEW")
            self.assertEqual(d["skipped"],[{"page":2,"reason":"no text layer"}])
            d["suggestions"][0]["printed"]="ii";draft.write_text(json.dumps(d))
            args=["--confirm-reviewed",str(draft),"--pdf",str(pdf),"--output",str(out),"--pages"]
            with patch.object(mod,"rpc",side_effect=AssertionError("network during review")),contextlib.redirect_stdout(log):
                with self.assertRaisesRegex(ValueError,"no suggestion"):mod.main(args+["2"])
                self.assertFalse(out.exists())
                mod.main(args+["1"])
                with self.assertRaisesRegex(ValueError,"already exists"):mod.main(args+["1"])
            self.assertEqual(json.loads(out.read_text()),[{**REPLY,"printed":"ii"}])
            self.assertEqual(out.stat().st_mode & 0o777,0o600)
            d["pdfSha256"]="0000"
            with self.assertRaisesRegex(ValueError,"edition"):mod.reviewed_payload(pdf,"1"*64,2,[1],d)

    def test_bad_refs_echoes_json_and_destinations_are_rejected(self):
        for value in ("0","3","2-1","1,1.5","-1"):
            with self.assertRaises(ValueError):mod.selection(value,2)
        for row in ({**REPLY,"page":True},{**REPLY,"page":2},{**REPLY,"en":TEXT},{**REPLY,"es":REPLY["en"]},{**REPLY,"extra":"x"}):
            with self.assertRaises(ValueError):mod.checked_row(row,1,TEXT)
        with self.assertRaises(ValueError):mod.decode('{"page":1,"page":2}')
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp)/".git").mkdir()
            with self.assertRaisesRegex(ValueError,"Git"):mod.output_path(str(Path(tmp)/"private.json"))
        with patch.object(mod,"rpc",side_effect=[{"models":[{"name":mod.MODEL}]},{"details":{"format":"gguf"},"remote_host":"remote.invalid"}]):
            with self.assertRaisesRegex(ValueError,"locally installed"):mod.check_model()

    def test_redirect_is_rejected_without_consulting_environment_proxies(self):
        with patch.dict(os.environ,{"HTTP_PROXY":"http://example.invalid","HTTPS_PROXY":"http://example.invalid",
                                    "ALL_PROXY":"http://example.invalid"}),patch.object(mod.http.client,"HTTPConnection") as local:
            local.return_value.getresponse.return_value.status=307
            with self.assertRaisesRegex(ValueError,"Redirects"):mod.rpc("/api/chat",{"test":True})
            local.assert_called_once_with("127.0.0.1",11434,timeout=60)
            self.assertEqual(local.return_value.request.call_count,1)
            local.return_value.close.assert_called_once()


if __name__=="__main__":unittest.main()
