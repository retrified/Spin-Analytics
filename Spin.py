import pandas as pd

df = pd.read_csv("sample_data.csv")

print("=== Baseball Pitching Analysis ===")
print(f"Average Velocity: {df['velocity'].mean():.2f} mph")
print(f"Average Spin Rate: {df['spin'].mean():.0f} rpm")

trend = df['velocity'].iloc[-1] - df['velocity'].iloc[0]
print(f"Velocity Trend: {'Increasing' if trend > 0 else 'Decreasing'}")