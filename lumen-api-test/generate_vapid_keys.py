import base64

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


private_key = ec.generate_private_key(ec.SECP256R1())
private_der = private_key.private_bytes(
    encoding=serialization.Encoding.DER,
    format=serialization.PrivateFormat.PKCS8,
    encryption_algorithm=serialization.NoEncryption(),
)
public_numbers = private_key.public_key().public_numbers()
public_bytes = (
    b"\x04"
    + public_numbers.x.to_bytes(32, "big")
    + public_numbers.y.to_bytes(32, "big")
)
public_key = base64.urlsafe_b64encode(public_bytes).rstrip(b"=").decode("ascii")

print("LUMEN_VAPID_PUBLIC_KEY:")
print(public_key)
print("\nLUMEN_VAPID_PRIVATE_KEY (base64 DER):")
print(base64.b64encode(private_der).decode("ascii"))
