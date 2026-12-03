"""Sanity check: webcam + YOLOv8 person detection. Press q to quit."""
import cv2
from ultralytics import YOLO

model = YOLO("yolov8n.pt")  # downloads automatically on first run
cap = cv2.VideoCapture(0)

while True:
    ok, frame = cap.read()
    if not ok:
        print("Camera not available")
        break
    res = model(frame, classes=[0], verbose=False)[0]  # class 0 = person
    out = res.plot()
    cv2.putText(out, f"People: {len(res.boxes)}", (20, 40),
                cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
    cv2.imshow("test_cam", out)
    if cv2.waitKey(1) & 0xFF == ord("q"):
        break

cap.release()
cv2.destroyAllWindows()
